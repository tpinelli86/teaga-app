"""Monta o índice da Fluke: número de item (Part#) → foto, página e datasheet, lendo as páginas de produto do site
brasileiro da Fluke listadas no mapa do site (sitemap-pt-br-products.xml).

A Fluke bloqueia robôs na busca e no link de dados técnicos (Cloudflare); as páginas de produto e o mapa do site são
liberados pelo robots.txt. Um pedido por segundo, cerca de 1.500 páginas (uns 25 minutos). Roda fora do servidor,
de vez em quando, e o resultado vai versionado em modules/vitrine/conteudo/fluke_itens.json:

    python scripts/indice_fluke.py modules/vitrine/conteudo/fluke_itens.json
"""

import html
import json
import re
import ssl
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

AGENTE = "TeagaPortfolio/1.0 (portfolio do Grupo Teaga)"
MAPA = "https://www.fluke.com/pt-br/sitemap-pt-br-products.xml"


def _contexto():
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def ler(url):
    url = urllib.parse.quote(url, safe=":/?&=%#")  # há endereços com acento ou travessão no mapa do site
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE})
    with urllib.request.urlopen(pedido, timeout=60, context=_contexto()) as r:
        return r.read().decode("utf-8", "replace")


def paginas_de_produto(mapa):
    return [u for u in re.findall(r"<loc>([^<]+)</loc>", mapa) if "/produto/" in u]


def ler_pagina(url, pagina):
    """[(part, {pagina, modelo, imagem, datasheet})] de uma página de produto."""
    imagem = re.search(r'<meta property="og:image" content="([^"]+)"', pagina)
    datasheet = re.search(r'<a href="([^"]+)"\s+class="event-data-sheet"', pagina)
    ds = html.unescape(datasheet.group(1)) if datasheet else ""
    if ds.startswith("/"):
        ds = "https://www.fluke.com" + ds
    saida = []
    # um bloco por modelo: o nome (às vezes com um ícone dentro) e o Part#
    for bloco in pagina.split('class="product-model"')[1:]:
        nome = re.search(r'<div class="model-name">(.*?)</div>', bloco, re.DOTALL)
        part = re.search(r'<span class="sku">Part#:\s*([0-9A-Z-]+)</span>', bloco)
        if not part:
            continue
        modelo = html.unescape(re.sub(r"<[^>]+>", "", nome.group(1))).strip() if nome else ""
        dados = {"pagina": url, "modelo": modelo, "imagem": imagem.group(1) if imagem else "", "datasheet": ds}
        saida.append((part.group(1).strip(), dados))
    return saida


def main(destino):
    """Grava o andamento a cada 100 páginas em <destino>.parcial e retoma dele se a leitura cair no meio."""
    parcial = Path(str(destino) + ".parcial")
    estado = json.loads(parcial.read_text(encoding="utf-8")) if parcial.exists() else {"lidas": [], "indice": {}}
    lidas, indice = set(estado["lidas"]), estado["indice"]
    urls = paginas_de_produto(ler(MAPA))
    falhas = 0
    for n, url in enumerate(urls, start=1):
        if url in lidas:
            continue
        try:
            for part, dados in ler_pagina(url, ler(url)):
                indice.setdefault(part, dados)
        except Exception as erro:  # noqa: BLE001 (uma página ruim não derruba a leitura)
            falhas += 1
            print(f"falhou {url}: {erro}", flush=True)
        lidas.add(url)
        if n % 100 == 0:
            parcial.write_text(json.dumps({"lidas": sorted(lidas), "indice": indice}), encoding="utf-8")
            print(f"{n}/{len(urls)} páginas, {len(indice)} itens, {falhas} falhas", flush=True)
        time.sleep(1)
    with open(destino, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(indice.items())), f, ensure_ascii=False, separators=(",", ":"))
    parcial.unlink(missing_ok=True)
    print(f"{len(urls)} páginas, {len(indice)} itens, {falhas} falhas")


if __name__ == "__main__":
    main(sys.argv[1])
