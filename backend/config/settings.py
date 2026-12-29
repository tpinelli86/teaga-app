"""Configuração do Django do App do Grupo Teagá.

Projeto separado do financeiro (decisão de 27/11/2026): banco e servidor próprios. O que vier do financeiro (cadastro
de produtos da Autho e, nas próximas entregas, os dados com login) chega pela API dele, nunca pelo banco dele.
Valores sensíveis vêm de variáveis de ambiente (ou de backend/.env em desenvolvimento). Ver backend/.env.example.
"""

import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")


def env(nome, padrao=None):
    valor = os.environ.get(nome, padrao)
    if valor is None:
        raise ImproperlyConfigured(f"Variável de ambiente obrigatória ausente: {nome}")
    return valor


DEBUG = env("DJANGO_DEBUG", "false").lower() == "true"

SECRET_KEY = env("DJANGO_SECRET_KEY")

ALLOWED_HOSTS = [h.strip() for h in env("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",") if h.strip()]
CSRF_TRUSTED_ORIGINS = [o.strip() for o in env("DJANGO_CSRF_TRUSTED_ORIGINS", "").split(",") if o.strip()]

# Produção atrás de proxy https (Render): cookies seguros e confiança no cabeçalho do proxy.
if env("DJANGO_HTTPS", "false").lower() == "true":
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
# O Render informa o endereço público do serviço.
if os.environ.get("RENDER_EXTERNAL_HOSTNAME"):
    ALLOWED_HOSTS.append(os.environ["RENDER_EXTERNAL_HOSTNAME"])
    CSRF_TRUSTED_ORIGINS.append(f"https://{os.environ['RENDER_EXTERNAL_HOSTNAME']}")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "modules.core",
    "modules.vitrine",
    "modules.bolso",
    "modules.assistente",
    "modules.inventario",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": env("DB_NAME", "teaga_app"),
        "USER": env("DB_USER", ""),
        "PASSWORD": env("DB_PASSWORD", ""),
        "HOST": env("DB_HOST", "localhost"),
        "PORT": env("DB_PORT", "5432"),
    }
}
# Banco por URL (Render ou Supabase): DATABASE_URL=postgresql://usuario:senha@host:5432/banco. Nunca versionar.
if env("DATABASE_URL", ""):
    from urllib.parse import unquote, urlparse

    _url = urlparse(env("DATABASE_URL", ""))
    DATABASES["default"].update(
        {
            "NAME": _url.path.lstrip("/") or "postgres",
            "USER": unquote(_url.username or ""),
            "PASSWORD": unquote(_url.password or ""),
            "HOST": _url.hostname or "",
            "PORT": str(_url.port or 5432),
            # connect_timeout: se o banco cair (o Render reiniciou o Postgres em 05/12/2026, 00:52), a conexão desiste
            # em poucos segundos em vez de prender os workers e derrubar a verificação de funcionamento.
            "OPTIONS": {
                "sslmode": env("DB_SSLMODE", "require"),
                "connect_timeout": int(env("DB_CONNECT_TIMEOUT", "5")),
            },
        }
    )

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "pt-br"
TIME_ZONE = "America/Sao_Paulo"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
# Telas já compiladas (npm run build): o Django serve as páginas numa porta só.
TELAS_COMPILADAS = BASE_DIR.parent / "frontend" / "dist"
if TELAS_COMPILADAS.is_dir():
    WHITENOISE_ROOT = TELAS_COMPILADAS
    WHITENOISE_INDEX_FILE = True

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}

# Conexão com o financeiro (só leitura). Endereço do financeiro e a chave de serviço que ele deu a este app.
# Sem as duas, a importação da Autho pede um arquivo (--arquivo-autho). A chave nunca vai para o navegador.
FINANCEIRO_URL = env("FINANCEIRO_URL", "").rstrip("/")
FINANCEIRO_CHAVE_APP = env("FINANCEIRO_CHAVE_APP", "")

# Login Microsoft (entrega 2): o mesmo Supabase do financeiro. O endereço e a chave pública (publishable) são feitos
# para ficar no navegador; nenhum segredo do Supabase fica neste app. Sem eles, o "Entrar" não aparece.
SUPABASE_URL = env("SUPABASE_URL", "").rstrip("/")
SUPABASE_CHAVE_PUBLICA = env("SUPABASE_CHAVE_PUBLICA", "")

# Assistente técnico: Claude (API da Anthropic) responde com os documentos dos fabricantes. A chave fica só no
# servidor (ANTHROPIC_API_KEY, lida pelo SDK); sem ela o assistente fica desligado. No Mac, quem entrou com
# `ant auth login` liga com ASSISTENTE_LIGADO=true (o SDK usa esse login no lugar da chave).
ASSISTENTE_LIGADO = (bool(env("ANTHROPIC_API_KEY", "")) or env("ASSISTENTE_LIGADO", "") == "true") and bool(
    FINANCEIRO_URL
)
ASSISTENTE_MODELO = env("ASSISTENTE_MODELO", "claude-opus-5-5")
ASSISTENTE_ESFORCO = env("ASSISTENTE_ESFORCO", "medium")  # low | medium | high: profundidade e custo por pergunta
# Consulta técnica pelo assistente do Vendas (decisão de 18/12/2026: um só assistente, o do Vendas, que chama o técnico
# daqui). Chave de serviço: no WhatsApp não há o login da pessoa. Sem ela, a rota fica desligada.
CHAVE_CONSULTA_TECNICA = env("CHAVE_CONSULTA_TECNICA", "")
# A mesma consulta para o sistema da B&S (27/12/2026), com chave própria: dá para desligar um sem parar o outro.
CHAVE_CONSULTA_TECNICA_BES = env("CHAVE_CONSULTA_TECNICA_BES", "")
# Aba Assistente: o app repassa ao assistente do Vendas com o token da pessoa (sem chave deste app). Endereço público.
VENDAS_URL = env("VENDAS_URL", "").rstrip("/")
