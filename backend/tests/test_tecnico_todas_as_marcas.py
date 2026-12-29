"""O Técnico com todas as marcas, a pesquisa na internet e a fila da Festo. Nenhum teste chama serviço de fora."""

from datetime import timedelta
from types import SimpleNamespace as NS

import pytest
from django.core.management import call_command
from django.test import Client
from django.utils import timezone

from modules.assistente import chat, festo
from modules.assistente.models import PerguntaFesto, SinalFesto
from tests.test_assistente import _arquivo, _ClienteFalso, _doc, _resp

pytestmark = pytest.mark.django_db
VENDAS = {"HTTP_AUTHORIZATION": "Bearer do-vendas"}
CARACTERISTICAS = "Cilindro ISO 15552, diâmetro 32, curso 100, amortecimento regulável. Qual o código?"


@pytest.fixture(autouse=True)
def _chaves(settings, monkeypatch):
    settings.ASSISTENTE_LIGADO = True
    settings.CHAVE_CONSULTA_TECNICA, settings.CHAVE_CONSULTA_TECNICA_BES = "do-vendas", "da-bes"
    monkeypatch.setattr(festo, "PASSO", 0.01)


def _ligar(logada=True):
    SinalFesto.objects.update_or_create(pk=1, defaults={"visto_em": timezone.now(), "logada": logada})


def _sinal(corpo=None, **quem):
    return Client().post("/api/assistente/festo/", corpo or {}, content_type="application/json", **(quem or VENDAS))


def test_marca_nova_entra_no_acervo_e_na_lista_do_modelo(tmp_path):
    sick = _doc(caminho="bes/sick/nanoscan3.pdf", marca="sick", paginas=["Scanner de segurança nanoScan3 alcance 3 m"])
    call_command("importar_documentos", _arquivo(tmp_path, [_doc(), sick]))
    assert "sick (SICK)" in chat._acervo() and "lenze (Lenze)" in chat._acervo()
    r = chat.executar("buscar_documentos", {"texto": "nanoscan3", "marca": "SICK"}, "", [])
    assert r["paginas"][0]["marca"] == "sick"
    with pytest.raises(ValueError):
        call_command("importar_documentos", _arquivo(tmp_path, [_doc(marca="../x")]))


def test_festo_recusa_concorrente_e_avisa_quando_ninguem_esta_ligado():
    _ligar()
    assert "SMC" in festo.perguntar("Equivalente do SMC CP96SDB32-100")["erro"]
    assert PerguntaFesto.objects.count() == 0
    SinalFesto.objects.update(visto_em=timezone.now() - timedelta(minutes=10))
    assert festo.perguntar(CARACTERISTICAS)["situacao"] == "fora"
    _ligar(logada=False)
    assert "entrar de novo" in festo.perguntar(CARACTERISTICAS)["aviso"]


def test_fila_da_festo_uma_por_vez_e_a_resposta_fica_guardada():
    _ligar()
    assert festo.perguntar(CARACTERISTICAS, espera=0)["situacao"] == "pendente"
    assert festo.perguntar(CARACTERISTICAS, espera=0)["situacao"] == "pendente"  # não vira duas
    festo.perguntar("Qual sensor serve no DSBC?", espera=0)
    entregue = _sinal({"logada": True, "versao": "1.4.0"}).json()["perguntas"]
    assert [p["texto"] for p in entregue] == [CARACTERISTICAS]
    assert _sinal({"logada": True}).json()["perguntas"] == []  # espera a primeira voltar
    volta = {"id": entregue[0]["id"], "resposta": "DSBC-32-100-PPVA-N3", "fontes": [{"titulo": "Ficha 1376426"}]}
    assert [p["texto"] for p in _sinal({"respostas": [volta]}).json()["perguntas"]] == ["Qual sensor serve no DSBC?"]
    lidos = []
    r = chat.executar("perguntar_festo", {"pergunta": CARACTERISTICAS}, "", lidos, False, 0, "B&S")
    assert r["resposta"] == "DSBC-32-100-PPVA-N3" and lidos[0]["titulo"] == "Ficha 1376426"
    assert "DSBC-32-100-PPVA-N3" in chat._acervo()


def test_pergunta_presa_ou_esquecida_vira_falha():
    _ligar()
    festo.perguntar(CARACTERISTICAS, espera=0)
    _sinal()
    PerguntaFesto.objects.update(entregue_em=timezone.now() - timedelta(minutes=5))
    _sinal()
    assert PerguntaFesto.objects.get().situacao == "falha"


def test_sinal_da_festo_so_com_a_chave_do_vendas():
    assert _sinal(HTTP_AUTHORIZATION="Bearer da-bes").status_code == 401
    assert _sinal(HTTP_AUTHORIZATION="Bearer ").status_code == 401
    assert _sinal({"respostas": [{"resposta": "sem id"}]}).status_code == 400


def test_consulta_traz_a_internet_nas_fontes_e_diz_que_a_festo_ainda_responde():
    _ligar()
    url = "https://www.smcworld.com/cp96"
    lida = NS(
        type="web_fetch_tool_result",
        content=NS(type="web_fetch_result", url=url, content=NS(title="CP96")),
    )
    pedido = NS(type="tool_use", id="t1", name="perguntar_festo", input={"pergunta": CARACTERISTICAS})
    cliente = _ClienteFalso(
        [
            _resp([lida, pedido], "tool_use"),
            _resp([NS(type="text", text="A Festo ainda responde.", citations=None)], "end_turn"),
        ]
    )
    chat.PRAZO, antes = chat.FOLGA, chat.PRAZO  # sem espera
    try:
        r = chat.responder([{"papel": "usuario", "texto": "Equivalente?"}], "", cliente, False, "B&S")
    finally:
        chat.PRAZO = antes
    assert r["pendente"] and r["consultados"][0]["url"] == url
    assert PerguntaFesto.objects.get().sistema == "B&S"
    nomes = [f["name"] for f in cliente.pedidos[0]["tools"]]
    assert {"web_search", "web_fetch", "perguntar_festo"} <= set(nomes)
    assert cliente.pedidos[-1]["messages"][2]["content"][-1]["text"] == chat.ESCREVA
    assert cliente.pedidos[-1]["tool_choice"] == {"type": "none"}  # no fim do prazo, só escreve


def test_consulta_aceita_qualquer_marca_do_acervo(monkeypatch):
    visto = []

    def responder(conversa, token, cliente=None, com_estoque=True, sistema=""):
        visto.append((conversa[0]["texto"], sistema))
        return {"resposta": "ok", "consultados": [], "uso": {"entrada": 1, "saida": 1, "cache": 0}, "pendente": True}

    monkeypatch.setattr(chat, "responder", responder)
    corpo = {"pergunta": "x", "marca": "murr"}
    r = Client().post("/api/assistente/consulta-tecnica/", corpo, content_type="application/json", **VENDAS)
    assert r.json()["pendente"] is True and "Murrelektronik" in visto[0][0] and visto[0][1] == "Vendas"


def _festo_ja_respondeu():
    _ligar()
    fontes = [{"titulo": "DNC-100-500-PPV-A"}, {"titulo": "DSBC-32-100-PPVA-N3"}]
    agora = timezone.now()
    PerguntaFesto.objects.create(
        texto=CARACTERISTICAS,
        situacao="respondida",
        resposta="É o DSBC-32-100-PPVA-N3.",
        fontes=fontes,
        respondida_em=agora,
    )
    return _resp(
        [NS(type="tool_use", id="t1", name="perguntar_festo", input={"pergunta": CARACTERISTICAS})], "tool_use"
    )


def _perguntar(*respostas):
    cliente = _ClienteFalso(respostas)
    return chat.responder([{"papel": "usuario", "texto": "Equivalente?"}], "", cliente, False, "B&S"), cliente


def test_sem_texto_o_tecnico_insiste_uma_vez_e_mostra_so_a_ficha_citada():
    mudo = _resp([NS(type="thinking", thinking="", signature="x")], "end_turn")
    fala = _resp([NS(type="text", text="Use o DSBC-32-100-PPVA-N3.", citations=None)], "end_turn")
    r, cliente = _perguntar(_festo_ja_respondeu(), mudo, fala)
    assert r["resposta"].startswith("Use o DSBC") and len(cliente.pedidos) == 3
    assert [c["titulo"] for c in r["consultados"]] == ["DSBC-32-100-PPVA-N3"]


def test_mudo_ate_o_fim_a_pessoa_recebe_o_que_a_festo_disse():
    r, _ = _perguntar(_festo_ja_respondeu(), _resp([], "end_turn"), _resp([], "end_turn"))
    assert "É o DSBC-32-100-PPVA-N3." in r["resposta"]
