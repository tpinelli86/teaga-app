"""Financeiro no bolso (entrega 2): o app só repassa leituras ao financeiro, com o token da própria pessoa."""

import io
import json
import urllib.error

import pytest
from django.test import Client

from modules.bolso import views

TOKEN = "Bearer " + "a" * 40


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
def financeiro(settings, monkeypatch):
    settings.FINANCEIRO_URL = "https://financeiro.exemplo"
    settings.FINANCEIRO_CHAVE_APP = "chave-de-servico-do-portfolio"
    pedidos = []

    def abrir(pedido, timeout, context):
        pedidos.append(pedido)
        return _Resposta(json.dumps({"abas": ["metas"]}).encode())

    monkeypatch.setattr(views.urllib.request, "urlopen", abrir)
    return pedidos


def test_repassa_a_leitura_com_o_token_da_pessoa_e_sem_a_chave_do_app(financeiro):
    resposta = Client().get("/api/financeiro/app/bolso/eu/", HTTP_AUTHORIZATION=TOKEN)
    assert resposta.status_code == 200
    assert resposta.json() == {"abas": ["metas"]}
    assert resposta["Cache-Control"] == "no-store"
    [pedido] = financeiro
    assert pedido.full_url == "https://financeiro.exemplo/api/app/bolso/eu/"
    assert pedido.get_method() == "GET"
    assert pedido.get_header("Authorization") == TOKEN  # o da pessoa, nunca a chave de serviço
    assert "chave-de-servico" not in str(pedido.header_items())


@pytest.mark.parametrize(
    "caminho",
    [
        "acompanhamento-orcamento/2027/lancamentos/",
        "app/bolso/projetos/",
        "vendas/AUTHO_VP/2027-04/",
        "app/bolso/estoque/",
        "app/bolso/estoque/busca/",
        "app/bolso/estoque/produto/",
        "app/bolso/estoque/fichas/",
        "app/bolso/estoque/pedidos/",
        "app/bolso/estoque/pedido/",
        "app/bolso/comites/projetos/",
        "app/bolso/comites/projetos/12/345/",
        "app/bolso/comites/projetos/12/345/cronograma/",
        "app/bolso/comites/sop/",
    ],
)
def test_leituras_da_lista_passam(financeiro, caminho):
    assert Client().get(f"/api/financeiro/{caminho}", HTTP_AUTHORIZATION=TOKEN).status_code == 200


def test_repassa_os_filtros_da_consulta(financeiro):
    Client().get(
        "/api/financeiro/acompanhamento-orcamento/2027/?empresas=Autho+VP&empresas=B%26S&meses=3",
        HTTP_AUTHORIZATION=TOKEN,
    )
    assert financeiro[0].full_url == (
        "https://financeiro.exemplo/api/acompanhamento-orcamento/2027/?empresas=Autho+VP&empresas=B%26S&meses=3"
    )


@pytest.mark.parametrize(
    "caminho",
    [
        "pessoas-papeis/",  # fora da lista
        "fechamento/2027/fechar/",
        "folha/2027/",
        "app/produtos-autho/",  # rota da chave de serviço
        "app/bolso/eu/../../folha/2027/",
        "app/bolso/estoque/valores/",  # só as leituras de estoque da lista
        "sop/comite/2026-10/fechar/",  # o app não fecha nem reabre comitê
        "app/bolso/comites/projetos/12/",  # só a lista e o projeto da reunião
        "app/bolso/comites/outro/",
    ],
)
def test_so_passam_as_leituras_da_lista(financeiro, caminho):
    resposta = Client().get(f"/api/financeiro/{caminho}", HTTP_AUTHORIZATION=TOKEN)
    assert resposta.status_code == 404
    assert financeiro == []


def test_nada_de_gravar_pelo_app(financeiro):
    for metodo in ("post", "put", "patch", "delete"):
        resposta = getattr(Client(), metodo)("/api/financeiro/app/bolso/eu/", HTTP_AUTHORIZATION=TOKEN)
        assert resposta.status_code == 405
    assert financeiro == []


def test_estoque_repassa_a_busca_e_o_codigo(financeiro):
    Client().get("/api/financeiro/app/bolso/estoque/produto/?codigo=DSBC-32-100%2FX", HTTP_AUTHORIZATION=TOKEN)
    assert financeiro[0].full_url == "https://financeiro.exemplo/api/app/bolso/estoque/produto/?codigo=DSBC-32-100%2FX"


def test_sem_login_nao_sai_daqui(financeiro):
    assert Client().get("/api/financeiro/app/bolso/eu/").status_code == 401
    assert Client().get("/api/financeiro/app/bolso/eu/", HTTP_AUTHORIZATION="Bearer x").status_code == 401
    assert financeiro == []


def test_resposta_do_financeiro_passa_com_o_status(settings, monkeypatch):
    settings.FINANCEIRO_URL = "https://financeiro.exemplo"

    def negar(pedido, timeout, context):
        raise urllib.error.HTTPError(
            pedido.full_url,
            403,
            "Forbidden",
            {"Content-Type": "application/json"},
            io.BytesIO(b'{"detail": "Sem acesso."}'),
        )

    monkeypatch.setattr(views.urllib.request, "urlopen", negar)
    resposta = Client().get("/api/financeiro/app/bolso/dre/", HTTP_AUTHORIZATION=TOKEN)
    assert resposta.status_code == 403 and resposta.json() == {"detail": "Sem acesso."}


def test_financeiro_fora_do_ar(settings, monkeypatch):
    settings.FINANCEIRO_URL = "https://financeiro.exemplo"

    def cair(pedido, timeout, context):
        raise urllib.error.URLError("sem rede")

    monkeypatch.setattr(views.urllib.request, "urlopen", cair)
    assert Client().get("/api/financeiro/app/bolso/eu/", HTTP_AUTHORIZATION=TOKEN).status_code == 502


def test_sem_financeiro_configurado(settings):
    settings.FINANCEIRO_URL = ""
    assert Client().get("/api/financeiro/app/bolso/eu/", HTTP_AUTHORIZATION=TOKEN).status_code == 503


def test_configuracao_do_login_so_tem_o_que_e_publico(settings):
    settings.SUPABASE_URL = "https://projeto.supabase.co"
    settings.SUPABASE_CHAVE_PUBLICA = "sb_publishable_x"
    settings.FINANCEIRO_URL = "https://financeiro.exemplo"
    settings.FINANCEIRO_CHAVE_APP = "chave-de-servico-do-portfolio"
    dados = Client().get("/api/bolso/configuracao/").json()
    assert dados == {
        "supabase_url": "https://projeto.supabase.co",
        "supabase_chave_publica": "sb_publishable_x",
        "ligado": True,
    }
