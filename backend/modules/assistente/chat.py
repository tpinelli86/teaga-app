"""O assistente técnico: Claude responde com os documentos dos fabricantes e o estoque da Autho, citando a fonte.

Laço de ferramentas feito aqui (Messages API), porque as ferramentas rodam neste servidor: a busca no Postgres do
app e a leitura do estoque no financeiro com o token da própria pessoa (o financeiro decide o que ela vê). Nada é
gravado: nem no Omie, nem no financeiro, nem aqui (a conversa vive no aparelho de quem pergunta).
"""

import json
import urllib.error
import urllib.parse
import urllib.request

import anthropic
from django.conf import settings

from modules.bolso.views import _contexto_ssl

from . import busca

MAX_VOLTAS = 10  # chamadas ao modelo por pergunta (cada busca ou leitura é uma volta)
MAX_TOKENS = 16000
TEMPO_FINANCEIRO = 60
FALLBACK_BETA = "server-side-fallback-2026-07-01"

SISTEMA = """\
Você é o assistente técnico da Autho, distribuidora oficial da Lenze, da Omron e da Festo no Brasil (Grupo Teagá).
Quem pergunta é um vendedor ou técnico da Autho, no celular. Responda em português do Brasil, direto e curto.

Regras:
- Responda só com o que achar nos documentos (ferramentas buscar_documentos e ler_paginas). Leia a página antes de
  afirmar um dado técnico. Cite cada dado assim: (Título do documento, p. N).
- Nunca invente código de produto, número de peça, parâmetro ou valor. Se os documentos não trazem, diga que não
  achou e o que procurou; sugira o que perguntar ao fabricante.
- Equivalente de concorrente ou substituto de produto fora de linha: primeiro levante as características do produto
  original (pergunte ao vendedor o que faltar), depois procure o equivalente nos documentos e mostre o que confere e
  o que não confere. Deixe claro que a escolha final é de quem vende.
- Estoque e "a chegar" da Autho: use consultar_estoque com o código. Mostre só quantidades e datas; nunca preço,
  custo ou cliente.
- Festo: os documentos da Festo ainda não estão aqui. Diga que, para Festo, o vendedor use o assistente da Festo.
- Os documentos são de uso interno da Autho.
"""

FERRAMENTAS = [
    {
        "name": "buscar_documentos",
        "description": (
            "Busca nos catálogos, manuais e apresentações dos fabricantes (Lenze e Omron) as páginas que contêm as "
            "palavras. Devolve título, número do documento, página e um trecho (termos encontrados entre « »). Use "
            "códigos de produto e termos técnicos; os documentos são quase todos em inglês, alguns em português e "
            "alemão: tente nas duas línguas. Aspas pedem a expressão exata."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "texto": {"type": "string", "description": "Palavras ou código a procurar."},
                "marca": {"type": "string", "enum": ["lenze", "omron"], "description": "Só desta marca."},
                "limite": {"type": "integer", "description": "Quantas páginas devolver (até 20; padrão 10)."},
            },
            "required": ["texto"],
            "additionalProperties": False,
        },
    },
    {
        "name": "ler_paginas",
        "description": (
            "Lê o texto completo de até 5 páginas seguidas de um documento (use o documento_id e a página que a "
            "busca devolveu). Tabelas de PDF podem vir com as colunas desalinhadas: confira com cuidado."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "documento_id": {"type": "integer"},
                "inicio": {"type": "integer", "description": "Primeira página."},
                "fim": {"type": "integer", "description": "Última página (no máximo 4 depois da primeira)."},
            },
            "required": ["documento_id", "inicio"],
            "additionalProperties": False,
        },
    },
    {
        "name": "consultar_estoque",
        "description": (
            "Estoque físico, disponível e 'a chegar' da Autho para um código ou descrição de produto, como o "
            "financeiro mostra a quem está perguntando. Só quantidades e datas."
        ),
        "input_schema": {
            "type": "object",
            "properties": {"codigo": {"type": "string", "description": "Código do produto ou parte da descrição."}},
            "required": ["codigo"],
            "additionalProperties": False,
        },
    },
]


# Quando quem pergunta é o assistente do Vendas (consulta técnica): ele já tem estoque, prazo e preço; aqui, só a parte
# técnica, sem a ferramenta de estoque (que usaria o login da pessoa, e no WhatsApp não há).
SISTEMA_CONSULTA = """
Quem pergunta agora é o assistente de vendas da Autho, em nome de um vendedor ou técnico. Responda só a parte técnica,
com as fontes. Não fale de estoque, preço nem prazo: ele consulta isso por conta própria."""

FERRAMENTAS_CONSULTA = [f for f in FERRAMENTAS if f["name"] != "consultar_estoque"]


class ErroAssistente(Exception):
    pass


def _estoque(codigo, token):
    if not settings.FINANCEIRO_URL:
        return {"erro": "A consulta de estoque não está ligada neste ambiente."}
    consulta = urllib.parse.urlencode({"q": codigo})
    pedido = urllib.request.Request(
        f"{settings.FINANCEIRO_URL}/api/app/bolso/estoque/busca/?{consulta}",
        headers={"Authorization": token, "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(pedido, timeout=TEMPO_FINANCEIRO, context=_contexto_ssl()) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            return {"erro": "Quem está perguntando não tem acesso ao estoque no financeiro."}
        return {"erro": f"O financeiro respondeu {e.code}."}
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return {"erro": "O financeiro não respondeu."}


def executar(nome, entrada, token, consultados, com_estoque=True):
    """Roda uma ferramenta e devolve o texto para o modelo. Erros voltam como texto, para o modelo explicar."""
    if not isinstance(entrada, dict):
        return {"erro": "Entrada inválida."}
    if nome == "buscar_documentos":
        texto = entrada.get("texto")
        if not isinstance(texto, str):
            return {"erro": "Faltou o texto."}
        achados = busca.buscar(texto, marca=entrada.get("marca"), limite=entrada.get("limite") or 10)
        return {"paginas": achados} if achados else {"paginas": [], "aviso": "Nada encontrado com essas palavras."}
    if nome == "ler_paginas":
        try:
            documento_id, inicio = int(entrada["documento_id"]), int(entrada["inicio"])
            fim = int(entrada["fim"]) if entrada.get("fim") is not None else None
        except (KeyError, TypeError, ValueError):
            return {"erro": "Faltou documento_id ou inicio."}
        lido = busca.ler_paginas(documento_id, inicio, fim)
        if not lido:
            return {"erro": "Documento não encontrado."}
        for pagina in lido["paginas"]:
            chave = (lido["documento_id"], pagina["pagina"])
            if chave not in {(c["documento_id"], c["pagina"]) for c in consultados}:
                consultados.append(
                    {
                        "documento_id": lido["documento_id"],
                        "marca": lido["marca"],
                        "titulo": lido["titulo"],
                        "pagina": pagina["pagina"],
                    }
                )
        return lido
    if nome == "consultar_estoque" and com_estoque:
        codigo = entrada.get("codigo")
        if not isinstance(codigo, str) or not codigo.strip():
            return {"erro": "Faltou o código."}
        return _estoque(codigo.strip()[:100], token)
    return {"erro": f"Ferramenta desconhecida: {nome}"}


def _cliente():
    return anthropic.Anthropic(max_retries=2, timeout=120)


def responder(conversa, token, cliente=None, com_estoque=True):
    """`conversa`: [{"papel": "usuario"|"assistente", "texto": "..."}], terminando numa pergunta do usuário.

    Devolve {"resposta": texto, "consultados": [páginas lidas], "uso": tokens}.
    """
    cliente = cliente or _cliente()
    mensagens = [{"role": "user" if m["papel"] == "usuario" else "assistant", "content": m["texto"]} for m in conversa]
    consultados, uso = [], {"entrada": 0, "saida": 0, "cache": 0}
    for _volta in range(MAX_VOLTAS):
        try:
            resposta = cliente.beta.messages.create(
                model=settings.ASSISTENTE_MODELO,
                max_tokens=MAX_TOKENS,
                system=[
                    {
                        "type": "text",
                        "text": SISTEMA if com_estoque else SISTEMA + SISTEMA_CONSULTA,
                        "cache_control": {"type": "ephemeral"},
                    }
                ],
                tools=FERRAMENTAS if com_estoque else FERRAMENTAS_CONSULTA,
                messages=mensagens,
                output_config={"effort": settings.ASSISTENTE_ESFORCO},
                betas=[FALLBACK_BETA],
                fallbacks="default",
            )
        except anthropic.RateLimitError as e:
            raise ErroAssistente("Muitas perguntas ao mesmo tempo. Tente de novo em um minuto.") from e
        except (anthropic.APIStatusError, anthropic.APIConnectionError) as e:
            raise ErroAssistente("O assistente não respondeu. Tente de novo em instantes.") from e
        uso["entrada"] += resposta.usage.input_tokens
        uso["saida"] += resposta.usage.output_tokens
        uso["cache"] += resposta.usage.cache_read_input_tokens or 0

        if resposta.stop_reason == "refusal":
            return {"resposta": "Não posso responder a essa pergunta.", "consultados": consultados, "uso": uso}
        mensagens.append({"role": "assistant", "content": resposta.content})
        pedidos = [b for b in resposta.content if b.type == "tool_use"]
        if resposta.stop_reason == "tool_use" and pedidos:
            resultados = [
                {
                    "type": "tool_result",
                    "tool_use_id": b.id,
                    "content": json.dumps(
                        executar(b.name, b.input, token, consultados, com_estoque), ensure_ascii=False
                    ),
                }
                for b in pedidos
            ]
            mensagens.append({"role": "user", "content": resultados})
            continue
        if resposta.stop_reason == "pause_turn":
            continue
        texto = "\n\n".join(b.text for b in resposta.content if b.type == "text").strip()
        if resposta.stop_reason == "max_tokens":
            texto += "\n\n(A resposta foi cortada por ser longa demais. Peça a continuação.)"
        return {"resposta": texto or "Não consegui montar uma resposta.", "consultados": consultados, "uso": uso}
    return {
        "resposta": "A pergunta pediu buscas demais. Tente ser mais específico (código do produto, série, assunto).",
        "consultados": consultados,
        "uso": uso,
    }
