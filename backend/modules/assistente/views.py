"""Rota do assistente técnico: só para quem entrou com a conta da empresa (o financeiro confirma quem é).

Nada é guardado: a conversa vem inteira do aparelho a cada pergunta e a resposta volta sem passar pelo banco.
"""

import json
import logging
import urllib.error
import urllib.request

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from modules.bolso.views import TOKEN, _contexto_ssl

from . import chat

log = logging.getLogger(__name__)
MAX_MENSAGENS = 30
MAX_TEXTO = 4000


def _erro(mensagem, status):
    resposta = JsonResponse({"detail": mensagem}, status=status)
    resposta["Cache-Control"] = "no-store"
    return resposta


def quem_e(token):
    """O perfil da pessoa no financeiro (o mesmo da tela do bolso), ou None se o token não vale."""
    pedido = urllib.request.Request(
        f"{settings.FINANCEIRO_URL}/api/app/bolso/eu/", headers={"Authorization": token, "Accept": "application/json"}
    )
    try:
        with urllib.request.urlopen(pedido, timeout=chat.TEMPO_FINANCEIRO, context=_contexto_ssl()) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            return None
        raise
    except ValueError:
        return None


def _conversa(corpo):
    conversa = corpo.get("conversa") if isinstance(corpo, dict) else None
    if not isinstance(conversa, list) or not conversa or len(conversa) > MAX_MENSAGENS:
        return None
    limpa = []
    for m in conversa:
        if not isinstance(m, dict) or m.get("papel") not in ("usuario", "assistente"):
            return None
        texto = m.get("texto")
        if not isinstance(texto, str) or not texto.strip() or len(texto) > MAX_TEXTO:
            return None
        limpa.append({"papel": m["papel"], "texto": texto.strip()})
    if limpa[0]["papel"] != "usuario" or limpa[-1]["papel"] != "usuario":
        return None
    return limpa


@csrf_exempt  # autenticação pelo token no cabeçalho, sem cookie: não há o que forjar entre sites
@require_POST
def perguntar(request):
    if not settings.ASSISTENTE_LIGADO:
        return _erro("O assistente técnico não está ligado neste ambiente.", 503)
    token = request.headers.get("Authorization", "")
    if not TOKEN.fullmatch(token):
        return _erro("Entre com a sua conta Microsoft.", 401)
    try:
        corpo = json.loads(request.body or b"{}")
    except ValueError:
        corpo = None
    conversa = _conversa(corpo)
    if not conversa:
        return _erro("Pergunta inválida.", 400)
    try:
        perfil = quem_e(token)
    except (urllib.error.URLError, TimeoutError, OSError):
        return _erro("O financeiro não respondeu para confirmar o seu acesso. Tente de novo em instantes.", 502)
    if not perfil or not perfil.get("abas"):
        return _erro("Entre com a sua conta Microsoft.", 401)
    try:
        resultado = chat.responder(conversa, token)
    except chat.ErroAssistente as e:
        return _erro(str(e), 502)
    log.info(
        "assistente: %s voltas de ferramenta, tokens entrada=%s saida=%s cache=%s",
        len(resultado["consultados"]),
        resultado["uso"]["entrada"],
        resultado["uso"]["saida"],
        resultado["uso"]["cache"],
    )
    resposta = JsonResponse({"resposta": resultado["resposta"], "consultados": resultado["consultados"]})
    resposta["Cache-Control"] = "no-store"
    return resposta
