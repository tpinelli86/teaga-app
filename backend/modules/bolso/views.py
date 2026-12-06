"""Financeiro no bolso (entrega 2): repasse das leituras do financeiro para quem entrou com a conta Microsoft.

O app não guarda nem calcula número financeiro e não decide quem vê o quê (decisão de 28/11/2026):
- O navegador entra pelo Supabase do financeiro (provedor Microsoft, contas da empresa) e manda o token da própria
  pessoa. Este servidor repassa o token ao financeiro, que valida, liga ao cadastro e aplica papel, empresa,
  departamento e carteira. Nenhuma chave deste app vai junto: a chave de serviço do portfólio não abre estes dados.
- Só passam leituras (GET) de uma lista fechada de rotas. Qualquer outra coisa nem sai daqui: gravar algo pelo app é
  impossível, mesmo com erro na tela.
- Nada fica guardado: sem banco, sem cache (no-store) e sem registrar o corpo das respostas.
"""

import re
import ssl
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings
from django.http import HttpResponse, JsonResponse
from django.views.decorators.http import require_GET

TEMPO_LIMITE = 90  # segundos: o financeiro calcula a DRE em até 15 s no servidor pequeno e pode estar acordando

# As leituras que o app usa, no formato do caminho depois de /api/ no financeiro.
ROTAS = [
    re.compile(r"app/bolso/eu/"),
    re.compile(r"app/bolso/dre/"),
    re.compile(r"app/bolso/metas/\d{4}/"),
    re.compile(r"app/bolso/minhas-vendas/\d{4}-\d{2}/"),
    re.compile(r"acompanhamento-orcamento/\d{4}/"),
    re.compile(r"acompanhamento-orcamento/\d{4}/lancamentos/"),
    re.compile(r"app/bolso/projetos/"),
    re.compile(r"vendas/unidades/"),
    re.compile(r"vendas/[A-Z0-9_]{1,40}/\d{4}-\d{2}/"),
    re.compile(r"app/bolso/estoque/"),  # estoque e a chegar (Etapa 3): só quantidades
    re.compile(r"app/bolso/estoque/(busca|produto|fichas|pedidos|pedido)/"),
    # comitês de Projetos e de S&OP (Etapa 4): só os fechados
    re.compile(r"app/bolso/comites/(projetos|sop)/"),
    re.compile(r"app/bolso/comites/projetos/\d{1,9}/\d{1,9}/(cronograma/)?"),
]
TOKEN = re.compile(r"Bearer [A-Za-z0-9._~+/=-]{20,4096}")


def _erro(mensagem, status):
    resposta = JsonResponse({"detail": mensagem}, status=status)
    resposta["Cache-Control"] = "no-store"
    return resposta


def _contexto_ssl():
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:  # pragma: no cover
        return ssl.create_default_context()


def permitido(caminho):
    return any(rota.fullmatch(caminho) for rota in ROTAS)


@require_GET
def configuracao(request):
    """O que o navegador precisa para o login Microsoft: endereço e chave pública do Supabase do financeiro (feitos
    para ficar no navegador). Vazio: login desligado neste ambiente."""
    resposta = JsonResponse(
        {
            "supabase_url": settings.SUPABASE_URL,
            "supabase_chave_publica": settings.SUPABASE_CHAVE_PUBLICA,
            "ligado": bool(settings.SUPABASE_URL and settings.SUPABASE_CHAVE_PUBLICA and settings.FINANCEIRO_URL),
        }
    )
    resposta["Cache-Control"] = "no-store"
    return resposta


@require_GET
def repassar(request, caminho):
    if not settings.FINANCEIRO_URL:
        return _erro("A conexão com o financeiro não está ligada neste ambiente.", 503)
    if not permitido(caminho):
        return _erro("Leitura não disponível no app.", 404)
    autorizacao = request.headers.get("Authorization", "")
    if not TOKEN.fullmatch(autorizacao):
        return _erro("Entre com a sua conta Microsoft.", 401)
    consulta = urllib.parse.urlencode(list(request.GET.lists()), doseq=True)
    endereco = f"{settings.FINANCEIRO_URL}/api/{caminho}" + (f"?{consulta}" if consulta else "")
    pedido = urllib.request.Request(
        endereco, headers={"Authorization": autorizacao, "Accept": "application/json"}, method="GET"
    )
    try:
        with urllib.request.urlopen(pedido, timeout=TEMPO_LIMITE, context=_contexto_ssl()) as r:
            corpo, status, tipo = r.read(), r.status, r.headers.get("Content-Type", "application/json")
    except urllib.error.HTTPError as e:
        corpo, status, tipo = e.read(), e.code, e.headers.get("Content-Type", "application/json")
    except (urllib.error.URLError, TimeoutError, OSError):
        return _erro("O financeiro não respondeu. Tente de novo em instantes.", 502)
    if "application/json" not in tipo:
        return _erro("Resposta inesperada do financeiro.", 502)
    resposta = HttpResponse(corpo, status=status, content_type="application/json")
    resposta["Cache-Control"] = "no-store"
    return resposta
