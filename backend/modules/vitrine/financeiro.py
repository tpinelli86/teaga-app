"""Leitura do cadastro de produtos da Autho no financeiro, pela API dele (só leitura).

O app não tem chave do Omie nem acesso ao banco do financeiro (projetos separados, decisão de 27/11/2026). O financeiro
expõe uma rota protegida por uma chave de serviço dada a este app:

    GET {FINANCEIRO_URL}/api/app/produtos-autho/?marcas=FESTO,OMRON,LENZE,FLUKE,... (as marcas de `fabricantes.MARCAS_DO_PORTFOLIO`)
    Authorization: Bearer {FINANCEIRO_CHAVE_APP}

Resposta (o mesmo formato do arquivo usado em --arquivo-autho):

    {"cadastros": {"<base>": {"<id>": {"codigo", "descricao", "marca", "familia"}}},
     "vendidos_12m": ["<código>", ...]}
"""

import gzip
import json
import ssl
import urllib.error
import urllib.request
from urllib.parse import urlencode

from django.conf import settings

from .fabricantes import MARCAS_DO_PORTFOLIO

TEMPO_LIMITE = 180  # segundos: o cadastro das quatro bases tem dezenas de milhares de itens


class FinanceiroIndisponivel(Exception):
    pass


def _certificados():
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def ler_resposta(dados):
    """(cadastros, vendidos) a partir do JSON da API ou do arquivo. Recusa formato inesperado."""
    if not isinstance(dados, dict) or not isinstance(dados.get("cadastros"), dict):
        raise FinanceiroIndisponivel("Resposta do financeiro sem a lista de cadastros.")
    cadastros = {str(base): produtos for base, produtos in dados["cadastros"].items() if isinstance(produtos, dict)}
    vendidos = {str(c) for c in dados.get("vendidos_12m") or []}
    return cadastros, vendidos


def produtos_autho():
    if not (settings.FINANCEIRO_URL and settings.FINANCEIRO_CHAVE_APP):
        raise FinanceiroIndisponivel(
            "Conexão com o financeiro não configurada (FINANCEIRO_URL e FINANCEIRO_CHAVE_APP)."
        )
    pedido = urllib.request.Request(
        f"{settings.FINANCEIRO_URL}/api/app/produtos-autho/?{urlencode({'marcas': ','.join(MARCAS_DO_PORTFOLIO)})}",
        headers={
            "Authorization": f"Bearer {settings.FINANCEIRO_CHAVE_APP}",
            "Accept": "application/json",
            "Accept-Encoding": "gzip",  # o cadastro passa de 30 MB em JSON; comprimido, cerca de 10 vezes menor
        },
    )
    try:
        with urllib.request.urlopen(pedido, timeout=TEMPO_LIMITE, context=_certificados()) as resposta:
            corpo = resposta.read()
            if resposta.headers.get("Content-Encoding") == "gzip":
                corpo = gzip.decompress(corpo)
            dados = json.loads(corpo.decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise FinanceiroIndisponivel(f"O financeiro respondeu {e.code} ao pedir os produtos da Autho.") from None
    except (OSError, ValueError) as e:
        raise FinanceiroIndisponivel(f"Não foi possível ler os produtos da Autho no financeiro: {e}") from None
    return ler_resposta(dados)
