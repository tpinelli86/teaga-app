"""Leitura do cadastro de produtos da Autho no financeiro, pela API dele (só leitura).

O app não tem chave do Omie nem acesso ao banco do financeiro (projetos separados, decisão de 27/11/2026). O financeiro
expõe uma rota protegida por uma chave de serviço dada a este app, em dois passos (uma base por pedido):

    GET {FINANCEIRO_URL}/api/app/produtos-autho/                 -> {"bases": ["AUTHO_CO_GO", ...], "vendidos_12m": [...]}
    GET {FINANCEIRO_URL}/api/app/produtos-autho/?base=AUTHO_VP&marcas=FESTO,OMRON,...
                                                                 -> {"cadastros": {"AUTHO_VP": {"<id>": {"codigo",
                                                                     "descricao", "marca", "familia"}}}}
    Authorization: Bearer {FINANCEIRO_CHAVE_APP}

O arquivo de --arquivo-autho tem o formato antigo, com todas as bases juntas:
{"cadastros": {"<base>": {...}}, "vendidos_12m": [...]}.
"""

import gzip
import json
import ssl
import urllib.error
import urllib.request
from urllib.parse import urlencode

from django.conf import settings

from .fabricantes import MARCAS_DO_PORTFOLIO

TEMPO_LIMITE = 180  # segundos por pedido: cada base tem dezenas de milhares de itens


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


def _pedir(parametros):
    pedido = urllib.request.Request(
        f"{settings.FINANCEIRO_URL}/api/app/produtos-autho/?{urlencode(parametros)}",
        headers={
            "Authorization": f"Bearer {settings.FINANCEIRO_CHAVE_APP}",
            "Accept": "application/json",
            "Accept-Encoding": "gzip",  # cada base passa de 10 MB em JSON; comprimido, cerca de 10 vezes menor
        },
    )
    try:
        with urllib.request.urlopen(pedido, timeout=TEMPO_LIMITE, context=_certificados()) as resposta:
            corpo = resposta.read()
            if resposta.headers.get("Content-Encoding") == "gzip":
                corpo = gzip.decompress(corpo)
            return json.loads(corpo)
    except urllib.error.HTTPError as e:
        raise FinanceiroIndisponivel(f"O financeiro respondeu {e.code} ao pedir os produtos da Autho.") from None
    except (OSError, ValueError) as e:
        raise FinanceiroIndisponivel(f"Não foi possível ler os produtos da Autho no financeiro: {e}") from None


def produtos_autho():
    """(bases, vendidos): `bases` é um gerador de (nome, {id: produto}) que pede ao financeiro UMA base por vez, para
    nem o financeiro nem o app terem o cadastro inteiro na memória (as quatro bases juntas estouraram os dois em
    27/11/2026). Primeiro pede o índice (bases e vendidos), depois cada base."""
    if not (settings.FINANCEIRO_URL and settings.FINANCEIRO_CHAVE_APP):
        raise FinanceiroIndisponivel(
            "Conexão com o financeiro não configurada (FINANCEIRO_URL e FINANCEIRO_CHAVE_APP)."
        )
    indice = _pedir({})
    if not isinstance(indice, dict) or not isinstance(indice.get("bases"), list):
        raise FinanceiroIndisponivel("Resposta do financeiro sem a lista de bases da Autho.")
    marcas = ",".join(MARCAS_DO_PORTFOLIO)

    def bases():
        for nome in indice["bases"]:
            cadastros, _ = ler_resposta(_pedir({"base": nome, "marcas": marcas}))
            yield from cadastros.items()

    return bases(), {str(c) for c in indice.get("vendidos_12m") or []}
