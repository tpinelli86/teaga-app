"""Leitura do portfólio da B&S a partir do site bes.com.br.

O site é uma página só: as áreas, as máquinas, as fichas técnicas e os vídeos ficam em variáveis do script da página
(`CATS` com as áreas e os itens, `VD` com vídeos extras por item) e alguns ajustes vêm depois, em código (ficha
trocada com `F('id').pdf=...` e item novo com `area.subs.splice(..., 0, {...})`). Esta leitura não executa o
JavaScript do site: lê os literais (ver `literal_js`) e reconhece só esses dois ajustes. Qualquer ficha que fique sem
item volta como aviso, para alguém olhar o site.
"""

import re
import ssl
import urllib.request
from pathlib import Path
from urllib.parse import urljoin

from .literal_js import LiteralInvalido, ler_literal, ler_variavel, textos_do_script

SITE = "https://bes.com.br/"
_FICHA = re.compile(r"fichas/[\w\-.]+\.pdf")
_CATALOGO = re.compile(r"catalogo/[\w\-.]+\.pdf")


class SiteMudou(ValueError):
    """O site não tem mais o formato esperado. A importação para sem tocar no que já está gravado."""


def _certificados():
    """Mesma escolha dos scripts do Omie: certifi se houver; senão, o arquivo do sistema (o Python do macOS não usa
    os certificados do sistema sozinho); senão, o padrão."""
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        pass
    if Path("/etc/ssl/cert.pem").exists():
        return ssl.create_default_context(cafile="/etc/ssl/cert.pem")
    return ssl.create_default_context()


def baixar(url=SITE, tempo=30):
    pedido = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (portfolio Grupo Teaga)"})
    try:
        resposta = urllib.request.urlopen(pedido, timeout=tempo, context=_certificados())
    except OSError as e:
        raise SiteMudou(f"Não consegui abrir {url}: {e}") from None
    with resposta:
        return resposta.read().decode("utf-8")


def _absoluto(caminho):
    return urljoin(SITE, caminho) if caminho else ""


_VIMEO = re.compile(r"vimeo\.com/(?:video/)?(\d+)")


def _video(v):
    """Vídeo no formato do site: [título, legenda, endereço, id do YouTube]. Vale o YouTube; sem ele, o Vimeo do
    endereço. Vídeo só com título e tamanho é arquivo que o site não publicou: fica de fora."""
    if not isinstance(v, list) or not v:
        return None
    titulo = str(v[0] or "")
    if len(v) >= 4 and v[3]:
        return {"titulo": titulo, "youtube": str(v[3])}
    vimeo = _VIMEO.search(str(v[2])) if len(v) >= 3 and v[2] else None
    if vimeo:
        return {"titulo": titulo, "vimeo": vimeo.group(1)}
    return None


def _chave_do_video(video):
    return f"yt:{video['youtube']}" if video.get("youtube") else f"vimeo:{video.get('vimeo')}"


def _ajustes(html, constantes):
    """Fichas trocadas e itens acrescentados por código depois da lista principal."""
    nomes_item = {m.group(1): m.group(2) for m in re.finditer(r"var\s+(\w+)\s*=\s*F\('([\w-]+)'\)", html)}
    nomes_area = {m.group(1): m.group(2) for m in re.finditer(r"var\s+(\w+)\s*=\s*catById\('([\w-]+)'\)", html)}
    fichas = {}
    for m in re.finditer(r"\b(\w+)\.pdf\s*=\s*['\"]([^'\"]+)['\"]", html):
        if m.group(1) in nomes_item:
            fichas[nomes_item[m.group(1)]] = m.group(2)
    for m in re.finditer(r"F\('([\w-]+)'\)\.pdf\s*=\s*['\"]([^'\"]+)['\"]", html):
        fichas[m.group(1)] = m.group(2)
    novos = []
    for m in re.finditer(r"\b(\w+)\.subs\.(?:splice\([^,()]+,\s*0\s*,|push\()\s*(?=\{)", html):
        area = nomes_area.get(m.group(1))
        if not area:
            continue
        try:
            item, _ = ler_literal(html, m.end(), constantes)
        except LiteralInvalido:
            continue
        if isinstance(item, dict) and item.get("id"):
            novos.append((area, item))
    return fichas, novos


def ler_portfolio(html):
    """Devolve (itens, avisos). Cada item é um dicionário com os campos de `ItemVitrine`."""
    constantes = textos_do_script(html)
    try:
        constantes["GB"] = ler_variavel(html, "GB", constantes)
    except LiteralInvalido:
        constantes["GB"] = []
    try:
        areas = ler_variavel(html, "CATS", constantes)
    except LiteralInvalido as e:
        raise SiteMudou(f"Não consegui ler a lista de áreas do site da B&S ({e}).") from None
    try:
        extras = ler_variavel(html, "VD")
    except LiteralInvalido:
        extras = {}
    if not isinstance(areas, list) or not areas:
        raise SiteMudou("O site da B&S não trouxe nenhuma área.")

    fichas_trocadas, novos = _ajustes(html, constantes)
    for id_area, item in novos:
        for area in areas:
            if area.get("id") == id_area and all(s.get("id") != item["id"] for s in area.get("subs", [])):
                area.setdefault("subs", []).append(item)
    fichas_no_site = set(_FICHA.findall(html))

    itens, usadas, ordem = [], set(), 0
    for area in areas:
        subs = area.get("subs") or []
        titulos = {s.get("id"): s.get("t") for s in subs}
        for sub in subs:
            ident = sub.get("id")
            if not ident:
                continue
            ordem += 1
            ficha = fichas_trocadas.get(ident) or sub.get("pdf") or ""
            if not ficha and f"fichas/{ident}.pdf" in fichas_no_site:
                ficha = f"fichas/{ident}.pdf"
            if ficha:
                usadas.add(ficha)
            videos, vistos = [], set()
            for v in (sub.get("vids") or []) + (extras.get(ident) or []):
                video = _video(v)
                if video and _chave_do_video(video) not in vistos:
                    vistos.add(_chave_do_video(video))
                    videos.append(video)
            if sub.get("yt") and f"yt:{sub['yt']}" not in vistos:
                videos.insert(0, {"titulo": str(sub.get("t") or ""), "youtube": str(sub["yt"])})
            imagens = [_absoluto(i) for i in (sub.get("img") or []) if isinstance(i, str)]
            if not imagens and isinstance(sub.get("cardImg"), str):
                imagens = [_absoluto(sub["cardImg"])]
            itens.append(
                {
                    "chave": f"bes:{ident}",
                    "codigo": "",
                    "nome": str(sub.get("t") or ident),
                    "marca": "B&S",
                    "area": str(area.get("n") or ""),
                    "grupo": str(titulos.get(sub.get("parent")) or ""),
                    "etiqueta": str(sub.get("tag") or ""),
                    "descricao": str(sub.get("d") or ""),
                    "destaques": [list(map(str, f)) for f in sub.get("facts") or [] if isinstance(f, list)],
                    "especificacoes": [list(map(str, f)) for f in sub.get("specs") or [] if isinstance(f, list)],
                    "beneficios": [str(b) for b in sub.get("bens") or [] if isinstance(b, str)],
                    "imagens": imagens,
                    "videos": videos,
                    "ficha_url": _absoluto(ficha),
                    "ordem": ordem,
                }
            )

    avisos = [f"Ficha sem item no site: {f}" for f in sorted(fichas_no_site - usadas)]
    for catalogo in sorted(set(_CATALOGO.findall(html))):
        ordem += 1
        nome = "Catálogo B&S " + (re.search(r"(\d{4})", catalogo).group(1) if re.search(r"(\d{4})", catalogo) else "")
        itens.append(
            {
                "chave": f"bes:{catalogo}",
                "codigo": "",
                "nome": nome.strip(),
                "marca": "B&S",
                "area": "Catálogos",
                "grupo": "",
                "etiqueta": "Catálogo completo em PDF",
                "descricao": "Todas as soluções da B&S num documento só, para enviar ao cliente.",
                "destaques": [],
                "especificacoes": [],
                "beneficios": [],
                "imagens": [],
                "videos": [],
                "ficha_url": _absoluto(catalogo),
                "ordem": 0,
                "tipo": "material",
            }
        )
    return itens, avisos
