"""Monta o índice da Omron: código do modelo (sem traço, como no Omie) → série, foto e datasheet, lendo as páginas de
série do site europeu da Omron listadas no mapa do site (industrial.omron.eu/en/sitemap.xml).

O robots.txt da Omron proíbe robôs na busca (/en/search), em /downloads/ e em PDFs; as páginas de produto e o mapa
do site são liberados. Cada página de série traz a tabela de pedido com todos os modelos (data-product="E3X-NA11-2M"
e o nome comercial "E3X-NA11 2M OMS"), a foto da série e a miniatura do datasheet, cujo nome dá o PDF público em
files.omron.eu (o link do PDF é para quem toca no app; o robô não baixa PDF). Um pedido por segundo, cerca de 530
páginas (uns 10 minutos). Roda fora do servidor, de vez em quando; o resultado vai versionado em
modules/vitrine/conteudo/omron_series.json:

    python scripts/indice_omron.py modules/vitrine/conteudo/omron_series.json
"""

import html
import json
import re
import ssl
import sys
import time
import urllib.request
from collections import Counter

AGENTE = "TeagaPortfolio/1.0 (portfolio do Grupo Teaga)"
SITE = "https://industrial.omron.eu"
MAPA = SITE + "/en/sitemap.xml"


def _contexto():
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def ler(url):
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE})
    with urllib.request.urlopen(pedido, timeout=60, context=_contexto()) as r:
        return r.read().decode("utf-8", "replace")


def compactar(codigo):
    return re.sub(r"[^A-Z0-9]", "", (codigo or "").upper())


def paginas_de_serie(mapa):
    """Páginas /en/products/<série> (um nível só: as de categoria têm mais níveis e não listam modelos)."""
    urls = re.findall(r"<loc>([^<]+)</loc>", mapa)
    return [u for u in urls if re.fullmatch(re.escape(SITE) + r"/en/products/[a-z0-9-]+", u)]


def ler_serie(url, pagina):
    """{código compacto: {serie, codigo, pagina, imagem, datasheet}} de uma página de série."""
    titulo = re.search(r"<h1[^>]*>\s*([^<]+)", pagina)
    serie = html.unescape(titulo.group(1)).strip() if titulo else ""
    imagem = re.search(r'<meta property="og:image" content="([^"]+)"', pagina)
    if imagem:
        imagem = html.unescape(imagem.group(1))
    else:  # a foto da série é a "_prod" que mais aparece na página
        fotos = re.findall(r"(https://[\w.-]+tinifycdn\.com/images/[\w.-]+_prod\.(?:jpg|png))", pagina)
        imagem = Counter(fotos).most_common(1)[0][0] if fotos else ""
    miniatura = re.search(r"/downloads/latest/datasheet/(\w+)/thumb/([\w.-]+)\.jpg", pagina)
    datasheet = (
        f"https://files.omron.eu/downloads/latest/datasheet/{miniatura.group(1)}/{miniatura.group(2)}.pdf"
        if miniatura
        else ""
    )
    modelos = re.findall(r'data-product="([^"]+)"', pagina) + re.findall(r'data-ga-label="([^"]+)" href=', pagina)
    saida = {}
    for modelo in modelos:
        modelo = html.unescape(modelo).strip()
        chave = compactar(modelo)
        if len(chave) >= 3 and chave not in saida:
            saida[chave] = {"serie": serie, "codigo": modelo, "pagina": url, "imagem": imagem, "datasheet": datasheet}
    return saida


def main(destino):
    urls = paginas_de_serie(ler(MAPA))
    indice, falhas = {}, 0
    for n, url in enumerate(urls, start=1):
        try:
            for chave, dados in ler_serie(url, ler(url)).items():
                indice.setdefault(chave, dados)
        except OSError:
            falhas += 1
        if n % 50 == 0:
            print(f"{n}/{len(urls)} séries, {len(indice)} modelos, {falhas} falhas", flush=True)
        time.sleep(1)
    with open(destino, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(indice.items())), f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(urls)} séries, {len(indice)} modelos, {falhas} falhas")


if __name__ == "__main__":
    main(sys.argv[1])
