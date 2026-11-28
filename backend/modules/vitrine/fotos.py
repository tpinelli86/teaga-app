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

Outras marcas (pesquisa de 27/11/2026): Omron tem as fotos num CDN pelo número de catálogo com hífens
(NA5-7W001S-V1), mas o Omie guarda o código sem hífens; falta um jeito confiável de converter. Fluke dá para indexar
pelo mapa do site (1.847 produtos). Lenze, Spirax Sarco e Wika não têm foto por código.
"""

import re
import ssl
import urllib.request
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
