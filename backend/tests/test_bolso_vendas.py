"""Aba Assistente: o app só repassa ao assistente do Vendas, com o token da pessoa e X-Canal: app."""

import io
import json
import urllib.error

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from modules.bolso import vendas

TOKEN = "Bearer " + "b" * 40


class _Resposta(io.BytesIO):
    def __init__(self, corpo, status=200, tipo="application/json"):
        super().__init__(corpo)
        self.status = status
        self.headers = {"Content-Type": tipo}

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


@pytest.fixture
def vendas_no_ar(settings, monkeypatch):
    settings.VENDAS_URL = "https://vendas.exemplo"
    settings.CHAVE_CONSULTA_TECNICA = "chave-que-nao-pode-sair"
    pedidos = []

    def abrir(pedido, timeout, context):
        pedidos.append((pedido, timeout))
        return _Resposta(json.dumps({"conversa": 7, "texto": "ok", "acoes": []}).encode())

    monkeypatch.setattr(vendas.urllib.request, "urlopen", abrir)
    return pedidos


def test_mensagem_vai_ao_vendas_com_o_token_da_pessoa_e_o_canal(vendas_no_ar):
    arquivo = SimpleUploadedFile("pedido.pdf", b"%PDF-1.4 conteudo", content_type="application/pdf")
    r = Client().post(
        "/api/vendas/assistente/mensagens/",
        {"texto": "Preço do DSBC-32-100", "conversa_id": "12", "arquivo": arquivo},
        HTTP_AUTHORIZATION=TOKEN,
    )
    assert r.status_code == 200 and r.json()["conversa"] == 7
    assert r["Cache-Control"] == "no-store"
    pedido, tempo = vendas_no_ar[0]
    assert pedido.full_url == "https://vendas.exemplo/api/assistente/mensagens/"
    assert pedido.get_method() == "POST" and tempo == vendas.TEMPO_MENSAGEM
    cab = {k.lower(): v for k, v in pedido.header_items()}
    assert cab["authorization"] == TOKEN and cab["x-canal"] == "app"
    assert cab["content-type"].startswith("multipart/form-data; boundary=")
    assert b"Pre\xc3\xa7o do DSBC-32-100" in pedido.data and b'name="conversa_id"\r\n\r\n12' in pedido.data
    assert b'filename="pedido.pdf"' in pedido.data and b"%PDF-1.4 conteudo" in pedido.data
    assert b"chave-que-nao-pode-sair" not in pedido.data and "chave-que-nao-pode-sair" not in str(cab)


@pytest.mark.parametrize(
    "caminho", ["assistente/estado/", "assistente/conversas/", "assistente/conversas/31/", "assistente/pdf-pedido/"]
)
def test_leituras_do_assistente_passam(vendas_no_ar, caminho):
    r = Client().get(f"/api/vendas/{caminho}?id=VP-123", HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 200
    pedido, _ = vendas_no_ar[0]
    assert pedido.get_method() == "GET" and pedido.full_url == f"https://vendas.exemplo/api/{caminho}?id=VP-123"


@pytest.mark.parametrize(
    "caminho",
    [
        "cotacoes/",
        "precos/simular/",
        "assistente/celulares/",
        "assistente/conversas/x/",
        "../api/eu/",
        "whatsapp/webhook/",
    ],
)
def test_so_passam_as_rotas_do_assistente(vendas_no_ar, caminho):
    assert Client().get(f"/api/vendas/{caminho}", HTTP_AUTHORIZATION=TOKEN).status_code == 404
    assert not vendas_no_ar


def test_metodo_errado_e_sem_login_nao_saem(vendas_no_ar):
    c = Client()
    assert c.get("/api/vendas/assistente/mensagens/", HTTP_AUTHORIZATION=TOKEN).status_code == 405
    assert c.post("/api/vendas/assistente/estado/", {}, HTTP_AUTHORIZATION=TOKEN).status_code == 405
    assert c.post("/api/vendas/assistente/mensagens/", {"texto": "oi"}).status_code == 401
    assert c.get("/api/vendas/assistente/estado/").status_code == 401
    assert not vendas_no_ar


def test_mensagem_invalida(vendas_no_ar):
    c = Client()
    for corpo in ({"texto": "  "}, {"texto": "x" * 8001}, {"texto": "oi", "conversa_id": "1; drop"}):
        assert c.post("/api/vendas/assistente/mensagens/", corpo, HTTP_AUTHORIZATION=TOKEN).status_code == 400
    assert not vendas_no_ar


def test_resposta_do_vendas_passa_com_o_status(settings, monkeypatch):
    settings.VENDAS_URL = "https://vendas.exemplo"

    def abrir(pedido, timeout, context):
        corpo = io.BytesIO(b'{"detail": "O assistente est\\u00e1 desligado para voc\\u00ea."}')
        raise urllib.error.HTTPError(pedido.full_url, 403, "Forbidden", {"Content-Type": "application/json"}, corpo)

    monkeypatch.setattr(vendas.urllib.request, "urlopen", abrir)
    r = Client().get("/api/vendas/assistente/estado/", HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 403 and "desligado" in r.json()["detail"]


def test_vendas_fora_do_ar_e_demora(settings, monkeypatch):
    settings.VENDAS_URL = "https://vendas.exemplo"
    monkeypatch.setattr(
        vendas.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(urllib.error.URLError("x"))
    )
    assert Client().get("/api/vendas/assistente/estado/", HTTP_AUTHORIZATION=TOKEN).status_code == 502
    monkeypatch.setattr(vendas.urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(TimeoutError()))
    r = Client().post("/api/vendas/assistente/mensagens/", {"texto": "oi"}, HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 504


def test_sem_vendas_configurado(settings):
    settings.VENDAS_URL = ""
    assert Client().get("/api/vendas/assistente/estado/", HTTP_AUTHORIZATION=TOKEN).status_code == 503


def test_pdf_da_cotacao_passa_como_arquivo(vendas_no_ar, monkeypatch):
    def responde(corpo, tipo):
        monkeypatch.setattr(vendas.urllib.request, "urlopen", lambda *a, **k: _Resposta(corpo, tipo=tipo))

    url = "/api/vendas/assistente/pdf-pedido/arquivo/?id=AUTHO::1"
    responde(b"%PDF-1.4", "application/pdf")
    r = Client().get(url, HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 200 and r["Content-Type"] == "application/pdf" and r.content == b"%PDF-1.4"
    assert Client().get(url).status_code == 401
    # só essa rota devolve PDF, e página HTML nunca passa
    assert Client().get("/api/vendas/assistente/estado/", HTTP_AUTHORIZATION=TOKEN).status_code == 502
    responde(b"<html>", "text/html")
    assert Client().get(url, HTTP_AUTHORIZATION=TOKEN).status_code == 502


def test_correcao_vai_ao_vendas(vendas_no_ar):
    url = "/api/vendas/assistente/corrigir/"
    r = Client().post(url, {"mensagem": "9", "certo": " É aéreo. "}, HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 200
    pedido, _ = vendas_no_ar[0]
    assert json.loads(pedido.data) == {"mensagem": 9, "certo": "É aéreo."}
    assert Client().get(url, HTTP_AUTHORIZATION=TOKEN).status_code == 405
    for ruim in (
        {"mensagem": "x", "certo": "a"},
        {"mensagem": "9", "certo": ""},
        {"mensagem": "9", "certo": "a" * 1201},
    ):
        assert Client().post(url, ruim, HTTP_AUTHORIZATION=TOKEN).status_code == 400
    assert len(vendas_no_ar) == 1
