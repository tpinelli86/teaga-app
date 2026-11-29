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

Omron (28/11/2026): o robots.txt da Omron proíbe robôs na busca, em /downloads/ e em PDFs, mas libera as páginas de
série. `scripts/indice_omron.py` lê uma vez as ~520 páginas de série do site europeu (fora do servidor) e grava
`conteudo/omron_series.json`: cada modelo da tabela de pedido (E3X-NA11-2M, "E3X-NA11 2M OMS") com a foto e o
datasheet da série. O PDF é o público de files.omron.eu, com o nome da miniatura que a página mostra; o robô não o
baixa, só guarda o link para quem toca. O Omie guarda o código sem traço, e o índice é chaveado pelo código sem
traço, então o cruzamento é direto e vale para todos os itens Omron do cadastro. Roda junto com `--fotos`, sem pedido
nenhum à Omron. A foto é da série, não do modelo exato. O de-para da lista de preços da Omron
(`conteudo/omron_codigos.json`, só as colunas de código) dá o código do catálogo com traço que a ficha mostra.

Fluke (28/11/2026): o código do Omie é o número de item da Fluke (Part#, ex.: 2074974 = Fluke 87V). A busca do site
é fechada a robôs, mas as páginas de produto (listadas no mapa do site) trazem os modelos com o Part#, a foto e o
link de dados técnicos. `scripts/indice_fluke.py` lê essas páginas uma vez (fora do servidor) e grava
`conteudo/fluke_itens.json`; aqui o índice só é cruzado com os itens, sem nenhum pedido à Fluke, e roda junto com
`--fotos`. O link de dados técnicos da Fluke (…/ds) passa por uma verificação anti-robô da Cloudflare, que o
navegador de quem toca resolve sozinho; o servidor não abre esse PDF.

Lenze, Spirax Sarco e Wika não têm foto por código.
"""

import hashlib
import json
import re
import ssl
import tempfile
import threading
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


def baixar_foto_festo(numero):
    """Bytes da foto da Festo pelo número de peça, com o certificado intermediário que o servidor da Festo não manda.

    Existe para o Omie: ele baixa a foto da URL que recebe e não consegue abrir o servidor da Festo (falta o
    intermediário; teste de 28/11/2026). O app serve a mesma foto num endereço próprio, só de números de peça."""
    if not re.fullmatch(r"\d{3,9}", numero or ""):
        raise FonteIndisponivel("Número de peça inválido.")
    pedido = urllib.request.Request(f"{FESTO_PASTA}{numero}.jpg", headers={"User-Agent": _AGENTE})
    try:
        with urllib.request.urlopen(pedido, timeout=60, context=_contexto()) as resposta:
            return resposta.read(5_000_000)
    except OSError as e:
        raise FonteIndisponivel(f"Foto da Festo indisponível: {e}") from None


# Fotos que o app entrega ao Omie (decisão de 28/11/2026). O Omie não baixou a foto da Festo (certificado) nem as da
# Omron (3.840 px, PNG). O app baixa do fabricante, converte para JPEG de até 1.000 px e entrega num endereço próprio.
HOSTS_PARA_OMIE = ("ftp.festo.com", "tinifycdn.com", "media.fluke.com", "files.omron.eu")
LADO_MAXIMO = 1000


def serve_para_omie(url):
    """A foto é de um fabricante conhecido? (só essas passam pelo app; foto posta à mão vai como está)."""
    host = urllib.parse.urlsplit(url or "").hostname or ""
    return url.startswith("https://") and any(host == h or host.endswith("." + h) for h in HOSTS_PARA_OMIE)


# Converter foto grande ocupa dezenas de MB (uma PNG de 3.840 px aberta em RGBA passa de 30 MB): com a subida para o
# Omie mais rápida, 4 conversões ao mesmo tempo estouraram os 512 MB do app (29/11/2026). Por isso: uma conversão por
# vez em cada processo, a foto reduzida já na leitura quando é JPEG e o resultado guardado em disco (várias fotos da
# Omron são a mesma imagem da série: converte uma vez só).
_CONVERSAO = threading.Lock()
# Uma foto da Omron tinha 8.000 × 4.583 px em JPEG progressivo: só abrir passa de 200 MB. O servidor de imagens da
# Omron (tinify) entrega já reduzida pelo endereço; o que não puder ser pedido reduzido e passar disto, não converte.
MAXIMO_DE_PIXELS = 12_000_000


def _ja_reduzida(url):
    """Endereço da foto já no tamanho do Omie quando o servidor do fabricante sabe reduzir (tinify, da Omron)."""
    host = urllib.parse.urlsplit(url).hostname or ""
    if host.endswith("tinifycdn.com"):
        base = url.split("?", 1)[0]
        return f"{base}?resize.method=fit&resize.width={LADO_MAXIMO}&resize.height={LADO_MAXIMO}"
    return url


_PASTA_CONVERTIDAS = Path(tempfile.gettempdir()) / "fotos-para-omie"


def foto_para_omie(url):
    """Bytes JPEG (até 1.000 px, fundo branco onde era transparente) da foto do fabricante."""
    from io import BytesIO

    from PIL import Image

    if not serve_para_omie(url):
        raise FonteIndisponivel("Foto fora dos fabricantes conhecidos.")
    guardada = _PASTA_CONVERTIDAS / (hashlib.sha256(url.encode()).hexdigest() + ".jpg")
    if guardada.exists():
        return guardada.read_bytes()
    with _CONVERSAO:
        if guardada.exists():
            return guardada.read_bytes()
        pedido = urllib.request.Request(_ja_reduzida(url), headers={"User-Agent": _AGENTE})
        try:
            with urllib.request.urlopen(pedido, timeout=60, context=_contexto()) as resposta:
                dados = resposta.read(15_000_000)
            imagem = Image.open(BytesIO(dados))  # só lê o cabeçalho: o tamanho vem antes de abrir a imagem inteira
            if imagem.size[0] * imagem.size[1] > MAXIMO_DE_PIXELS:
                raise FonteIndisponivel(f"Foto grande demais para converter ({imagem.size[0]}×{imagem.size[1]}).")
            imagem.draft("RGB", (LADO_MAXIMO, LADO_MAXIMO))  # JPEG: já lê reduzida (as outras ignoram)
            imagem.thumbnail((LADO_MAXIMO, LADO_MAXIMO))
            if imagem.mode in ("RGBA", "LA", "P"):
                imagem = imagem.convert("RGBA")
                fundo = Image.new("RGB", imagem.size, (255, 255, 255))
                fundo.paste(imagem, mask=imagem.getchannel("A"))
                imagem = fundo
            saida = BytesIO()
            imagem.convert("RGB").save(saida, "JPEG", quality=85, optimize=True)
            del imagem, dados
        except (OSError, ValueError, Image.DecompressionBombError) as e:
            raise FonteIndisponivel(f"Foto indisponível: {e}") from None
        conteudo = saida.getvalue()
        try:
            _PASTA_CONVERTIDAS.mkdir(parents=True, exist_ok=True)
            temporario = guardada.with_suffix(".tmp")
            temporario.write_bytes(conteudo)
            temporario.replace(guardada)
        except OSError:
            pass  # sem disco, só não guarda
        return conteudo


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

_CODIGOS_OMRON = Path(__file__).with_name("conteudo") / "omron_codigos.json"
_SERIES_OMRON = Path(__file__).with_name("conteudo") / "omron_series.json"


@cache
def codigos_omron():
    """De-para código do Omie (sem traço) → código do catálogo Omron (com traço).

    Tirado só das duas primeiras colunas da lista de preços da Omron São Paulo FY26/27 (enviada pelo Thomaz em
    28/11/2026); preço nenhum vem para cá."""
    try:
        return json.loads(_CODIGOS_OMRON.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


@cache
def series_omron():
    """{código sem traço: {serie, codigo, pagina, imagem, datasheet}} gerado por scripts/indice_omron.py."""
    try:
        return json.loads(_SERIES_OMRON.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def _compacto(codigo):
    return re.sub(r"[^A-Z0-9]", "", (codigo or "").upper())


def _por_serie(indice):
    """[(começo do código, dados)] das séries, da mais longa para a mais curta: E3XNA (série E3X-NA) antes de E3X."""
    series = {}
    for dados in indice.values():
        partes = (dados.get("serie") or "").split()
        inicio = _compacto(partes[0]) if partes else ""
        if len(inicio) >= 3:
            series.setdefault(inicio, dados)
    return sorted(series.items(), key=lambda par: len(par[0]), reverse=True)


def achar_omron(codigo, indice, series):
    """Dados do modelo exato no índice; sem ele, os da série mais longa que começa o código (o site europeu não lista
    as variações vendidas no Brasil: E3XNA44V herda a série E3X-NA). None quando nenhuma série bate."""
    chave = _compacto(codigo)
    if chave in indice:
        return indice[chave]
    return next((dados for inicio, dados in series if chave.startswith(inicio)), None)


@transaction.atomic
def aplicar_omron(indice=None):
    """Foto e datasheet da série nos itens Omron da Autho, pelo índice. Foto do comercial e datasheet revisado ficam."""
    indice = series_omron() if indice is None else indice
    series = _por_serie(indice)
    fotos_do_indice = {d["imagem"] for d in indice.values() if d.get("imagem")}
    mudar, achou = [], 0
    campos = ["imagens", "datasheet_url", "datasheet_situacao"]
    for item in ItemVitrine.objects.filter(empresa=EmpresaDoGrupo.AUTHO, marca="Omron").only("id", "codigo", *campos):
        dados = achar_omron(item.codigo, indice, series)
        achou += bool(dados)
        antes = [item.imagens, item.datasheet_url, item.datasheet_situacao]
        if not item.imagens or all(i in fotos_do_indice for i in item.imagens):
            item.imagens = [dados["imagem"]] if dados and dados.get("imagem") else []
        # sem datasheet em PDF, o link leva à página do produto (decisão de 28/11/2026)
        link = (dados.get("datasheet") or dados.get("pagina")) if dados else ""
        if link and item.datasheet_situacao != ItemVitrine.Datasheet.REVISADO:
            item.datasheet_url, item.datasheet_situacao = link, ItemVitrine.Datasheet.PAGINA
        if antes != [item.imagens, item.datasheet_url, item.datasheet_situacao]:
            mudar.append(item)
    ItemVitrine.objects.bulk_update(mudar, campos, batch_size=1000)
    return {"no_indice": achou, "mudaram": len(mudar)}


# ---------- Fluke ----------

_ITENS_FLUKE = Path(__file__).with_name("conteudo") / "fluke_itens.json"


@cache
def itens_fluke():
    """{Part#: {pagina, modelo, imagem, datasheet}} gerado por scripts/indice_fluke.py."""
    try:
        return json.loads(_ITENS_FLUKE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


@transaction.atomic
def aplicar_fluke(indice=None):
    """Foto e datasheet dos itens Fluke da Autho pelo índice. Foto do comercial e datasheet revisado ficam."""
    indice = itens_fluke() if indice is None else indice
    fotos_do_indice = {d["imagem"] for d in indice.values() if d.get("imagem")}
    mudar, achou = [], 0
    campos = ["imagens", "datasheet_url", "datasheet_situacao"]
    for item in ItemVitrine.objects.filter(empresa=EmpresaDoGrupo.AUTHO, marca="Fluke").only("id", "codigo", *campos):
        dados = indice.get((item.codigo or "").strip())
        achou += bool(dados)
        antes = [item.imagens, item.datasheet_url, item.datasheet_situacao]
        if not item.imagens or all(i in fotos_do_indice for i in item.imagens):  # foto do robô (ou nenhuma)
            item.imagens = [dados["imagem"]] if dados and dados.get("imagem") else []
        # sem datasheet em PDF, o link leva à página do produto (decisão de 28/11/2026)
        link = (dados.get("datasheet") or dados.get("pagina")) if dados else ""
        if link and item.datasheet_situacao != ItemVitrine.Datasheet.REVISADO:
            item.datasheet_url, item.datasheet_situacao = link, ItemVitrine.Datasheet.PAGINA
        if antes != [item.imagens, item.datasheet_url, item.datasheet_situacao]:
            mudar.append(item)
    ItemVitrine.objects.bulk_update(mudar, campos, batch_size=1000)
    return {"no_indice": achou, "mudaram": len(mudar)}
