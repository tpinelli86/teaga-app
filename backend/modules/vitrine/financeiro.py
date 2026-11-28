"""Leitura do cadastro de produtos da Autho no financeiro, pela API dele (só leitura).

O app não tem chave do Omie nem acesso ao banco do financeiro (projetos separados, decisão de 27/11/2026). O financeiro
expõe duas rotas protegidas por uma chave de serviço dada a este app:

    GET {FINANCEIRO_URL}/api/app/produtos-autho/           (com Accept-Encoding: gzip, ~0,4 MB)
        {"gerado_em": "...", "campos": ["codigo", "descricao", "marca", "familia"],
         "produtos": [["543306", "Cilindro compacto", "FESTO", "Festo - Atuadores"], ...]}
    GET {FINANCEIRO_URL}/api/app/produtos-autho/vendidos/
        {"vendidos_12m": ["<código>", ...]}
    Authorization: Bearer {FINANCEIRO_CHAVE_APP}

A lista já junta as quatro bases da Autho (uma linha por marca e código) e é montada pela rotina do Omie no
financeiro; ele não abre os cadastros no pedido. O --arquivo-autho aceita esse formato ou o antigo, com as bases
separadas: {"cadastros": {"<base>": {"<id>": {...}}}, "vendidos_12m": [...]}.
"""

import gzip
import json
import ssl
import urllib.error
import urllib.request

from django.conf import settings

TEMPO_LIMITE = 120  # segundos por pedido


class FinanceiroIndisponivel(Exception):
    pass


def _certificados():
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def ler_resposta(dados):
    """(cadastros, vendidos) a partir do JSON da API ou do arquivo. Recusa formato inesperado.

    A lista consolidada vira uma base só ("AUTHO"), no formato que `autho.candidatos` já entende."""
    if isinstance(dados, dict) and isinstance(dados.get("produtos"), list):
        campos = dados.get("campos") or ["codigo", "descricao", "marca", "familia"]
        linhas = (dict(zip(campos, linha, strict=False)) for linha in dados["produtos"] if isinstance(linha, list))
        vendidos = {str(c) for c in dados.get("vendidos_12m") or []}
        return {"AUTHO": {str(i): p for i, p in enumerate(linhas)}}, vendidos
    if not isinstance(dados, dict) or not isinstance(dados.get("cadastros"), dict):
        raise FinanceiroIndisponivel("Resposta do financeiro sem a lista de produtos.")
    cadastros = {str(base): produtos for base, produtos in dados["cadastros"].items() if isinstance(produtos, dict)}
    vendidos = {str(c) for c in dados.get("vendidos_12m") or []}
    return cadastros, vendidos


def _pedir(caminho):
    pedido = urllib.request.Request(
        f"{settings.FINANCEIRO_URL}/api/app/{caminho}",
        headers={
            "Authorization": f"Bearer {settings.FINANCEIRO_CHAVE_APP}",
            "Accept": "application/json",
            "Accept-Encoding": "gzip",
        },
    )
    try:
        with urllib.request.urlopen(pedido, timeout=TEMPO_LIMITE, context=_certificados()) as resposta:
            corpo = resposta.read()
            if resposta.headers.get("Content-Encoding") == "gzip":
                corpo = gzip.decompress(corpo)
            return json.loads(corpo)
    except urllib.error.HTTPError as e:
        if e.code == 503:
            raise FinanceiroIndisponivel(
                "O financeiro ainda não gerou a lista de produtos da Autho. No Shell do financeiro: "
                "python manage.py consolidar_catalogo_autho"
            ) from None
        raise FinanceiroIndisponivel(f"O financeiro respondeu {e.code} ao pedir os produtos da Autho.") from None
    except (OSError, ValueError) as e:
        raise FinanceiroIndisponivel(f"Não foi possível ler os produtos da Autho no financeiro: {e}") from None


def produtos_autho():
    """(cadastros, vendidos) pela API do financeiro: a lista consolidada da Autho e os códigos vendidos."""
    if not (settings.FINANCEIRO_URL and settings.FINANCEIRO_CHAVE_APP):
        raise FinanceiroIndisponivel(
            "Conexão com o financeiro não configurada (FINANCEIRO_URL e FINANCEIRO_CHAVE_APP)."
        )
    catalogo = _pedir("produtos-autho/")
    vendidos = _pedir("produtos-autho/vendidos/")
    if not isinstance(vendidos, dict):
        raise FinanceiroIndisponivel("Resposta do financeiro sem os códigos vendidos.")
    return ler_resposta({**catalogo, "vendidos_12m": vendidos.get("vendidos_12m") or []})
