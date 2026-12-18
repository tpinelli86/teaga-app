"""Aba Assistente: repasse ao assistente do Vendas (decisão de 18/12/2026).

Um só assistente, o do Vendas: ele guarda as conversas, aplica os papéis (os do financeiro) e, quando grava no Omie, o
faz com os dois passos garantidos no código dele. O app é só uma porta, como a tela do Vendas e o WhatsApp:
- o navegador manda o token da própria pessoa (o mesmo login Microsoft); este servidor repassa ao Vendas com
  `X-Canal: app`, sem chave nenhuma deste app e sem CORS (servidor a servidor);
- só uma lista fechada de rotas do assistente passa; nada fica guardado aqui (sem banco, no-store, sem registrar o
  corpo). A conversa fica no Vendas.
"""

import re
import urllib.error
import urllib.parse
import urllib.request
import uuid

from django.conf import settings
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt

from .views import TOKEN, _contexto_ssl, _erro

TEMPO_LEITURA = 60
TEMPO_MENSAGEM = 170  # o assistente pode dar várias voltas (preço, estoque, consulta técnica, Omie)
MAX_ARQUIVO = 15 * 1024 * 1024
MAX_TEXTO = 8000

LEITURAS = [
    re.compile(r"assistente/estado/"),
    re.compile(r"assistente/conversas/"),
    re.compile(r"assistente/conversas/\d{1,12}/"),
    re.compile(r"assistente/pdf-pedido/"),
]
MENSAGENS = "assistente/mensagens/"


def _multipart(campos, arquivo):
    """Monta o corpo multipart para o Vendas (texto, conversa_id e, se houver, o arquivo)."""
    fronteira = uuid.uuid4().hex
    partes = []
    for nome, valor in campos.items():
        partes.append(f'--{fronteira}\r\nContent-Disposition: form-data; name="{nome}"\r\n\r\n{valor}\r\n'.encode())
    if arquivo is not None:
        nome_arquivo = re.sub(r'[\r\n"]', "_", arquivo.name or "arquivo")[:200]
        tipo = arquivo.content_type or "application/octet-stream"
        cabecalho = (
            f'--{fronteira}\r\nContent-Disposition: form-data; name="arquivo"; filename="{nome_arquivo}"\r\n'
            f"Content-Type: {tipo}\r\n\r\n"
        )
        partes.append(cabecalho.encode("utf-8") + arquivo.read() + b"\r\n")
    partes.append(f"--{fronteira}--\r\n".encode())
    return b"".join(partes), f"multipart/form-data; boundary={fronteira}"


def _chamar(pedido, tempo):
    try:
        with urllib.request.urlopen(pedido, timeout=tempo, context=_contexto_ssl()) as r:
            corpo, status, tipo = r.read(), r.status, r.headers.get("Content-Type", "application/json")
    except urllib.error.HTTPError as e:
        corpo, status, tipo = e.read(), e.code, e.headers.get("Content-Type", "application/json")
    except TimeoutError:
        return _erro("O assistente demorou demais para responder. Tente de novo ou divida a pergunta.", 504)
    except (urllib.error.URLError, OSError):
        return _erro("O Vendas não respondeu. Tente de novo em instantes.", 502)
    if "application/json" not in tipo:
        return _erro("Resposta inesperada do Vendas.", 502)
    resposta = HttpResponse(corpo, status=status, content_type="application/json")
    resposta["Cache-Control"] = "no-store"
    return resposta


@csrf_exempt  # autenticação pelo token no cabeçalho, sem cookie: não há o que forjar entre sites
def repassar(request, caminho):
    if not settings.VENDAS_URL:
        return _erro("O assistente não está ligado neste ambiente.", 503)
    autorizacao = request.headers.get("Authorization", "")
    if caminho == MENSAGENS:
        if request.method != "POST":
            return _erro("Método não permitido.", 405)
    elif any(r.fullmatch(caminho) for r in LEITURAS):
        if request.method != "GET":
            return _erro("Método não permitido.", 405)
    else:
        return _erro("Rota não disponível no app.", 404)
    if not TOKEN.fullmatch(autorizacao):
        return _erro("Entre com a sua conta Microsoft.", 401)
    cabecalhos = {"Authorization": autorizacao, "Accept": "application/json", "X-Canal": "app"}
    endereco = f"{settings.VENDAS_URL}/api/{caminho}"

    if request.method == "GET":
        consulta = urllib.parse.urlencode(list(request.GET.lists()), doseq=True)
        if consulta:
            endereco += f"?{consulta}"
        return _chamar(urllib.request.Request(endereco, headers=cabecalhos, method="GET"), TEMPO_LEITURA)

    texto = request.POST.get("texto", "")
    conversa = request.POST.get("conversa_id", "")
    arquivo = request.FILES.get("arquivo")
    if len(texto) > MAX_TEXTO or (conversa and not conversa.isdigit()):
        return _erro("Mensagem inválida.", 400)
    if arquivo is not None and arquivo.size > MAX_ARQUIVO:
        return _erro("O arquivo passa de 15 MB.", 400)
    if not texto.strip() and arquivo is None:
        return _erro("Escreva a mensagem ou anexe um arquivo.", 400)
    campos = {"texto": texto}
    if conversa:
        campos["conversa_id"] = conversa
    corpo, tipo = _multipart(campos, arquivo)
    pedido = urllib.request.Request(endereco, data=corpo, headers={**cabecalhos, "Content-Type": tipo}, method="POST")
    return _chamar(pedido, TEMPO_MENSAGEM)
