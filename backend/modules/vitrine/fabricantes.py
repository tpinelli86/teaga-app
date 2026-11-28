"""Onde achar o datasheet de um produto no site do fabricante, a partir da marca e do código do cadastro do Omie.

Regras conferidas em 27/11/2026, abrindo os sites:
- Festo: o código do Omie é o número de peça (ex.: 19208). O link vai direto ao PDF da ficha técnica em português,
  festo.com/br/pt/a/download-document/datasheet/<número> (o mesmo do botão "Faça o download da ficha técnica" da
  página do produto; conferido no navegador em 28/11/2026). Códigos internos (PRD00566) não são da Festo: ficam sem
  datasheet, para revisão. O servidor não consegue baixar o PDF (a Festo recusa acesso automático), então não dá para
  gerar uma versão com o logo da Autho: o link abre o PDF original da Festo no celular de quem toca.
- Omron: o código do Omie vem sem os hífens do catálogo (NA57W001SV1 × NA5-7W001S-V1), mas a busca do site da Omron
  acha o produto e o datasheet nos dois formatos. Não há endereço direto pelo código; o link é a busca, e o comercial
  pode trocar pela página exata na revisão.
- Lenze, Fluke, Spirax Sarco, Wika, Qimarox e Impaqt: sem regra por enquanto. O item fica sem datasheet até alguém
  informar o endereço.

Marcas que a Autho distribui (site novo da Autho, 27/11/2026): Festo, Fluke, Impaqt, Lenze, Omron, Qimarox, Spirax
Sarco e Wika. A Piab saiu do portfólio. O cadastro do Omie escreve algumas marcas de mais de um jeito (SPIRAXSARCO,
QUIMAROX): a chave é o texto do Omie em maiúsculas; o valor, o nome que o portfólio mostra.

O servidor não consegue conferir os links sozinho: o site da Festo recusa acesso automático (403). Por isso o vínculo
automático é só uma sugestão, marcada como tal, e o item da Autho só vai ao ar depois da revisão.
"""

import re
from urllib.parse import quote

from .models import ItemVitrine

MARCAS_DO_PORTFOLIO = {
    "FESTO": "Festo",
    "OMRON": "Omron",
    "LENZE": "Lenze",
    "FLUKE": "Fluke",
    "SPIRAX SARCO": "Spirax Sarco",
    "SPIRAXSARCO": "Spirax Sarco",
    "WIKA": "Wika",
    "QIMAROX": "Qimarox",
    "QUIMAROX": "Qimarox",
    "IMPAQT": "Impaqt",
}


def nome_da_marca(marca):
    """Nome da marca como o portfólio mostra; None para marca que não entra (Fluke, Wika, sem marca...)."""
    return MARCAS_DO_PORTFOLIO.get((marca or "").strip().upper())


def datasheet(marca, codigo):
    """(endereço, situação) do datasheet pela regra da marca."""
    marca = (marca or "").strip().upper()
    codigo = (codigo or "").strip()
    if not codigo:
        return "", ItemVitrine.Datasheet.SEM
    if marca == "FESTO" and re.fullmatch(r"\d{3,9}", codigo):
        return f"https://www.festo.com/br/pt/a/download-document/datasheet/{codigo}", ItemVitrine.Datasheet.PAGINA
    if marca == "OMRON":
        return f"https://industrial.omron.eu/en/search?q={quote(codigo)}", ItemVitrine.Datasheet.BUSCA
    return "", ItemVitrine.Datasheet.SEM
