"""Rota do assistente técnico: só para quem entrou com a conta da empresa (o financeiro confirma quem é).

Nada é guardado: a conversa vem inteira do aparelho a cada pergunta e a resposta volta sem passar pelo banco.
"""

import hmac
import json
import logging
import urllib.error
import urllib.request

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from modules.bolso.views import TOKEN, _contexto_ssl

from . import chat, festo, marcas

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


MAX_LICOES, MAX_LICAO = 10, 1500
DA_BES = (
    "(Quem pergunta é o sistema da B&S, empresa do Grupo que projeta e monta máquinas, em nome da engenharia: responda "
    "para quem vai aplicar o componente em uma máquina, não para quem vende.)\n\n"
)


def _de_quem(enviada):
    """O sistema dono da chave enviada ("Vendas" ou "B&S"), ou None. Compara todas, em tempo constante."""
    dono = None
    for nome, chave in (("Vendas", settings.CHAVE_CONSULTA_TECNICA), ("B&S", settings.CHAVE_CONSULTA_TECNICA_BES)):
        if chave and hmac.compare_digest(enviada.encode(), f"Bearer {chave}".encode()):
            dono = nome
    return dono


def _licoes(valor):
    """As correções aprovadas que o sistema mandou (27/12/2026), ou None se vieram fora do formato."""
    if valor is None:
        return []
    if not isinstance(valor, list) or len(valor) > MAX_LICOES:
        return None
    if not all(isinstance(x, str) and x.strip() and len(x) <= MAX_LICAO for x in valor):
        return None
    return [x.strip() for x in valor]


@csrf_exempt  # chamada de servidor a servidor (o Vendas), com a chave de serviço no cabeçalho
@require_POST
def consulta_tecnica(request):
    """O assistente do Vendas pergunta a parte técnica (decisão de 18/12/2026: um só assistente, o do Vendas). Desde
    27/12/2026 o sistema da B&S também pergunta, com a chave dele, e os dois mandam as correções aprovadas (`licoes`).

    Só leitura e sem estoque: devolve a resposta com as páginas lidas e o uso, para o Vendas somar ao custo. Nada é
    guardado aqui; quem guarda a conversa é o Vendas.
    """
    if not settings.ASSISTENTE_LIGADO or not (settings.CHAVE_CONSULTA_TECNICA or settings.CHAVE_CONSULTA_TECNICA_BES):
        return _erro("A consulta técnica não está ligada neste ambiente.", 503)
    sistema = _de_quem(request.headers.get("Authorization", ""))
    if sistema is None:
        return _erro("Chave inválida.", 401)
    try:
        corpo = json.loads(request.body or b"{}")
    except ValueError:
        corpo = None
    if not isinstance(corpo, dict):
        return _erro("Pergunta inválida.", 400)
    pergunta, contexto, marca = corpo.get("pergunta"), corpo.get("contexto") or "", corpo.get("marca")
    if not isinstance(pergunta, str) or not pergunta.strip() or len(pergunta) > MAX_TEXTO:
        return _erro("Pergunta inválida.", 400)
    if not isinstance(contexto, str) or len(contexto) > MAX_TEXTO or not (marca is None or marcas.valida(marca)):
        return _erro("Pergunta inválida.", 400)
    licoes = _licoes(corpo.get("licoes"))
    if licoes is None:
        return _erro("Pergunta inválida.", 400)
    texto = pergunta.strip()
    if contexto.strip():
        texto = f"O que já se sabe na conversa: {contexto.strip()}\n\nPergunta: {texto}"
    if marca:
        texto += f"\n\n(Procure primeiro nos documentos da {marcas.nome(marca)}.)"
    if licoes:
        texto += (
            "\n\n<licoes_aprovadas>\nCorreções já aprovadas por quem conhece o assunto. Siga as que servem a este caso e "
            "diga quando uma delas contrariar o documento do fabricante.\n"
            + "\n".join(f"- {x}" for x in licoes)
            + "\n</licoes_aprovadas>"
        )
    if sistema == "B&S":
        texto = DA_BES + texto
    try:
        resultado = chat.responder([{"papel": "usuario", "texto": texto}], token="", com_estoque=False, sistema=sistema)
    except chat.ErroAssistente as e:
        return _erro(str(e), 502)
    log.info(
        "consulta técnica: %s (%s): %s páginas, tokens entrada=%s saida=%s",
        sistema,
        str(corpo.get("email") or "")[:200],
        len(resultado["consultados"]),
        resultado["uso"]["entrada"],
        resultado["uso"]["saida"],
    )
    fontes = [
        {"titulo": c["titulo"], "documento": c["documento_id"], "pagina": c["pagina"], "marca": c["marca"]}
        | ({"url": c["url"]} if c.get("url") else {})
        for c in resultado["consultados"]
    ]
    uso = {"entrada": resultado["uso"]["entrada"], "saida": resultado["uso"]["saida"]}
    resposta = JsonResponse(
        {"resposta": resultado["resposta"], "fontes": fontes, "uso": uso, "pendente": bool(resultado.get("pendente"))}
    )
    resposta["Cache-Control"] = "no-store"
    return resposta


@csrf_exempt  # servidor a servidor: a extensão do Chrome fala com o Vendas, e o Vendas repassa para cá
@require_POST
def festo_sinal(request):
    """A extensão da Festo deu sinal: entra o que ela respondeu, sai a próxima pergunta (no máximo uma)."""
    if not settings.CHAVE_CONSULTA_TECNICA or _de_quem(request.headers.get("Authorization", "")) != "Vendas":
        return _erro("Chave inválida.", 401)
    try:
        corpo = json.loads(request.body or b"{}")
        respostas = []
        for r in (corpo.get("respostas") or [])[:5]:
            respostas.append(
                {
                    "id": int(r["id"]),
                    "resposta": str(r.get("resposta") or "").strip()[:20000],
                    "erro": str(r.get("erro") or "").strip()[:300],
                    "fontes": [
                        {"titulo": str(f.get("titulo") or "")[:300], "tipo": str(f.get("tipo") or "")[:80]}
                        for f in (r.get("fontes") or [])[:20]
                        if isinstance(f, dict) and f.get("titulo")
                    ],
                }
            )
        perguntas = festo.sinal(corpo.get("logada") is not False, str(corpo.get("versao") or ""), respostas)
    except (AttributeError, KeyError, TypeError, ValueError):
        return _erro("Sinal inválido.", 400)
    return JsonResponse({"perguntas": perguntas})
