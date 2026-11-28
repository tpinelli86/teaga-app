"""Fotos dos produtos da Autho buscadas no fabricante, sem ninguém cadastrar à mão.

Festo (decisão de 27/11/2026): a Festo publica as fotos dos produtos num servidor de arquivos aberto, feito para a
ferramenta QuickSearch funcionar sem internet: ftp.festo.com/public/PNEUMATIC/SOFTWARE_SERVICE/Pictures/pic/, uma
foto por número de peça (<número>.jpg, cerca de 48 mil). O robô lê a lista desse diretório UMA vez (um pedido de ~6 MB)
e cruza com os códigos localmente: nenhum pedido por produto. O site www.festo.com recusa acesso automático (403) e
não é usado. A foto é exibida direto do servidor da Festo; aqui só se guarda o endereço.

O servidor da Festo não manda o certificado intermediário. O navegador se vira sozinho, o Python não: o intermediário
oficial (GlobalSign GCC R46 OV TLS CA 2025, válido até 23/06/2029) vai em `certificados/` e entra na verificação.
Nunca desligar a verificação.

A foto do robô só entra em item sem foto ou com foto que o próprio robô pôs: foto informada pelo comercial no admin
não é trocada.

Omron (28/11/2026): o site europeu da Omron (industrial.omron.eu) aceita acesso automático e a busca pelo código
devolve um quadro "highlight" com a série do produto: foto da série e, pela miniatura, o datasheet da série em PDF
público (files.omron.eu; o link "Datasheet" do quadro pede login). A busca acha bem pelo código do catálogo, com traço
(E3JK-RN13-2M); o Omie guarda sem traço (E3JKRN132M) e o nome quase nunca traz o com traço. O de-para vem da lista de
preços da Omron São Paulo FY26/27 (colunas "Código sem traço" e "Código com traço"; só os códigos, nenhum preço), em
`conteudo/omron_codigos.json`; sem ele, o robô tenta o código com traço do nome e, por fim, o código do Omie. A busca
é aproximada (para um acessório E39-R1S ela devolve a série E3S-CL), então a série só vale se o nome dela for o começo
do código (E3X-NA para E3XNA11). É um pedido por produto: só roda nos itens publicados, fora do início do servidor,
com `importar_vitrine --fotos-omron` (uns minutos). A foto é da série, não do modelo exato.

Fluke dá para indexar pelo mapa do site (1.847 produtos). Lenze, Spirax Sarco e Wika não têm foto por código.
"""

import html as _html
import json
import re
import ssl
import time
import urllib.parse
import urllib.request
from functools import cache
from pathlib import Path

from django.db import transaction

from .models import EmpresaDoGrupo, ItemVitrine

FESTO_PASTA = "https://ftp.festo.com/public/PNEUMATIC/SOFTWARE_SERVICE/Pictures/pic/"
_INTERMEDIARIO = Path(__file__).with_name("certificados") / "globalsign-gcc-r46-ov-2025.pem"
_AGENTE = "TeagaPortfolio/1.0 (portfolio do Grupo Teaga)"


class FonteIndisponivel(RuntimeError):
    pass


def _contexto():
    try:
        import certifi

        ctx = ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        ctx = ssl.create_default_context()
    ctx.load_verify_locations(str(_INTERMEDIARIO))
    return ctx


def numeros_com_foto_festo(html=None):
    """Números de peça que têm foto no servidor da Festo."""
    if html is None:
        pedido = urllib.request.Request(FESTO_PASTA, headers={"User-Agent": _AGENTE})
        try:
            with urllib.request.urlopen(pedido, timeout=180, context=_contexto()) as resposta:
                html = resposta.read().decode("utf-8", "replace")
        except OSError as e:
            raise FonteIndisponivel(f"Não consegui ler a lista de fotos da Festo: {e}") from None
    numeros = set(re.findall(r"/pic/(\d+)\.jpg\"", html, flags=re.IGNORECASE))
    if not numeros:
        raise FonteIndisponivel("A lista de fotos da Festo veio vazia: o servidor deve ter mudado.")
    return numeros


def _foto_do_robo(item):
    return not item.imagens or all(str(i).startswith(FESTO_PASTA) for i in item.imagens)


@transaction.atomic
def aplicar_festo(numeros):
    """Põe a foto nos itens Festo da Autho que têm foto no servidor; tira a do robô se a foto sumiu de lá."""
    mudar = []
    itens = ItemVitrine.objects.filter(empresa=EmpresaDoGrupo.AUTHO, marca="Festo").only("id", "codigo", "imagens")
    com_foto = 0
    for item in itens.iterator(chunk_size=2000):
        if not _foto_do_robo(item):
            continue
        codigo = (item.codigo or "").strip()
        nova = [f"{FESTO_PASTA}{codigo}.jpg"] if codigo in numeros else []
        com_foto += bool(nova)
        if item.imagens != nova:
            item.imagens = nova
            mudar.append(item)
    ItemVitrine.objects.bulk_update(mudar, ["imagens"], batch_size=1000)
    return {"com_foto": com_foto, "mudaram": len(mudar)}


# ---------- Omron ----------

OMRON_BUSCA = "https://industrial.omron.eu/en/search?q="
OMRON_FOTOS = "tinifycdn.com/"


_CODIGOS_OMRON = Path(__file__).with_name("conteudo") / "omron_codigos.json"


@cache
def codigos_omron():
    """De-para código do Omie (sem traço) → código do catálogo Omron (com traço).

    Tirado só das duas primeiras colunas da lista de preços da Omron São Paulo FY26/27 (enviada pelo Thomaz em
    28/11/2026); preço nenhum vem para cá. Para atualizar, gere de novo o arquivo com as colunas "Código sem traço"
    e "Código com traço" da lista nova."""
    try:
        return json.loads(_CODIGOS_OMRON.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def modelo_omron(codigo, nome):
    """Código do catálogo com hífens (E3JK-RN13-2M para E3JKRN132M): pelo de-para da lista de preços da Omron e, sem
    ele, pelo nome do Omie quando o nome traz; senão ''."""
    alvo = re.sub(r"[^A-Z0-9]", "", (codigo or "").upper())
    if not alvo:
        return ""
    if (codigo or "").strip().upper() in codigos_omron():
        return codigos_omron()[(codigo or "").strip().upper()]
    for token in re.findall(r"[A-Z0-9][A-Z0-9./-]*[A-Z0-9]", (nome or "").upper()):
        if "-" in token and re.sub(r"[^A-Z0-9]", "", token) == alvo:
            return token
    return ""


def serie_omron(pagina):
    """Lê a busca da Omron: {serie, imagem, datasheet} ou None.

    A foto vem do quadro da série. O link "Datasheet" do quadro pede login; o PDF público fica em files.omron.eu com o
    mesmo nome da miniatura que a busca mostra (…/datasheet/en/thumb/<nome>.jpg → …/datasheet/en/<nome>.pdf). Vale o
    primeiro datasheet da lista, que a busca ordena pela relevância para o código."""
    inicio = pagina.find('aside class="highlight"')
    if inicio < 0:
        return None
    bloco = pagina[inicio : inicio + 6000]
    imagem = re.search(r'<img[^>]+src="([^"]+)"', bloco)
    serie = re.search(r"<h3>\s*<a[^>]*>([^<]+)<", bloco)
    if not imagem:
        return None
    endereco = _html.unescape(imagem.group(1))
    # a mesma foto em tamanho maior (o CDN redimensiona pelo endereço)
    endereco = re.sub(r"resize\.width=\d+&resize\.height=\d+", "resize.width=600&resize.height=600", endereco)
    miniatura = re.search(r"/downloads/latest/datasheet/(\w+)/thumb/([\w.-]+)\.jpg", pagina)
    datasheet = (
        f"https://files.omron.eu/downloads/latest/datasheet/{miniatura.group(1)}/{miniatura.group(2)}.pdf"
        if miniatura
        else ""
    )
    return {
        "serie": _html.unescape(serie.group(1)).strip() if serie else "",
        "imagem": endereco,
        "datasheet": datasheet,
    }


def _serie_confere(serie, codigo):
    """A série do quadro começa o código? (E3X-NA para E3XNA11 sim; E3S-CL para E39R1S não)."""
    partes = (serie or "").split()
    inicio = re.sub(r"[^A-Z0-9]", "", partes[0].upper()) if partes else ""
    return len(inicio) >= 2 and re.sub(r"[^A-Z0-9]", "", codigo.upper()).startswith(inicio)


def _buscar_omron(consulta):
    pedido = urllib.request.Request(OMRON_BUSCA + urllib.parse.quote(consulta), headers={"User-Agent": _AGENTE})
    with urllib.request.urlopen(pedido, timeout=40, context=_contexto()) as resposta:
        return resposta.read().decode("utf-8", "replace")


def aplicar_omron(ler=_buscar_omron, pausa=0.7, todos=False):
    """Foto e datasheet da série nos itens Omron publicados da Autho. Foto informada à mão e datasheet revisado ficam."""
    itens = ItemVitrine.objects.filter(empresa=EmpresaDoGrupo.AUTHO, marca="Omron")
    if not todos:
        itens = itens.filter(publicado=True)
    achou = mudaram = falhas = 0
    for item in itens.only("id", "codigo", "nome", "imagens", "datasheet_url", "datasheet_situacao"):
        if item.imagens and not all(OMRON_FOTOS in str(i) for i in item.imagens):
            continue  # foto posta pelo comercial
        serie = None
        for consulta in dict.fromkeys(c for c in (modelo_omron(item.codigo, item.nome), item.codigo) if c):
            try:
                serie = serie_omron(ler(consulta))
            except OSError:
                falhas += 1
            if serie and not _serie_confere(serie["serie"], consulta):
                serie = None  # a busca é aproximada: só vale se a série for o começo do código
            if pausa:
                time.sleep(pausa)
            if serie:
                break
        campos = []
        nova = [serie["imagem"]] if serie else []
        if item.imagens != nova:
            item.imagens = nova
            campos.append("imagens")
        revisado = item.datasheet_situacao == ItemVitrine.Datasheet.REVISADO
        if serie and serie["datasheet"] and not revisado and item.datasheet_url != serie["datasheet"]:
            item.datasheet_url, item.datasheet_situacao = serie["datasheet"], ItemVitrine.Datasheet.PAGINA
            campos += ["datasheet_url", "datasheet_situacao"]
        achou += bool(serie)
        if campos:
            item.save(update_fields=campos)
            mudaram += 1
    return {"com_foto": achou, "mudaram": mudaram, "falhas": falhas}
