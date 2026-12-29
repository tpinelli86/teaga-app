"""Login do inventário: a conta Microsoft que o app já usa (Supabase do financeiro).

Diferente das telas do financeiro, aqui o app grava, e quem conta pode não ter cadastro no financeiro. Por isso este
servidor confirma o token no próprio Supabase e procura o e-mail na lista de liberados (`Pessoa`).
"""

import hashlib
import json
import re
import ssl
import time
import urllib.error
import urllib.request

import certifi
from django.conf import settings
from rest_framework import authentication, exceptions

from .models import Pessoa

TOKEN = re.compile(r"Bearer [A-Za-z0-9._~+/=-]{20,4096}")
VALIDADE = 120  # segundos em que um token já confirmado não é perguntado de novo (a tela salva a cada item)
_confirmados = {}  # resumo do token -> (e-mail, até quando); só na memória


class SemResposta(exceptions.APIException):
    status_code = 503
    default_detail = "Não foi possível confirmar o login agora. O que você digitou continua no aparelho."


def email_do_token(autorizacao):
    if not settings.SUPABASE_URL or not settings.SUPABASE_CHAVE_PUBLICA:
        raise SemResposta("O login não está ligado neste ambiente.")
    if not TOKEN.fullmatch(autorizacao):
        raise exceptions.AuthenticationFailed("Entre com a sua conta Microsoft.")
    resumo, agora = hashlib.sha256(autorizacao.encode()).hexdigest(), time.monotonic()
    guardado = _confirmados.get(resumo)
    if guardado and guardado[1] > agora:
        return guardado[0]
    pedido = urllib.request.Request(
        f"{settings.SUPABASE_URL}/auth/v1/user",
        headers={"Authorization": autorizacao, "apikey": settings.SUPABASE_CHAVE_PUBLICA},
    )
    try:
        with urllib.request.urlopen(
            pedido, timeout=10, context=ssl.create_default_context(cafile=certifi.where())
        ) as r:
            dados = json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise exceptions.AuthenticationFailed("Seu login expirou. Entre de novo.") from e
        raise SemResposta from e
    except (OSError, ValueError) as e:
        raise SemResposta from e
    email = (dados.get("email") or "").strip().lower()
    if not email or not dados.get("email_confirmed_at"):
        raise exceptions.AuthenticationFailed("A conta não tem e-mail confirmado.")
    for velho in [k for k, (_, ate) in _confirmados.items() if ate <= agora]:
        _confirmados.pop(velho, None)
    _confirmados[resumo] = (email, agora + VALIDADE)
    return email


class LoginDoInventario(authentication.BaseAuthentication):
    """`request.user` vira a `Pessoa` liberada, ou None se a conta não está na lista."""

    def authenticate(self, request):
        email = email_do_token(request.headers.get("Authorization", ""))
        return Pessoa.objects.filter(email=email, ativo=True).first(), email

    def authenticate_header(self, request):
        return "Bearer"
