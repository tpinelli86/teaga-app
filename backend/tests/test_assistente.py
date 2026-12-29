"""Assistente técnico: importação do texto dos documentos e busca por página."""

import gzip
import json
from types import SimpleNamespace as NS

import pytest
from django.core.management import call_command
from django.test import Client

from modules.assistente import chat, views
from modules.assistente.busca import PAGINAS_POR_LEITURA, buscar, ler_paginas
from modules.assistente.models import Documento, Pagina

pytestmark = pytest.mark.django_db


def _arquivo(tmp_path, documentos, nome="docs.jsonl.gz"):
    caminho = tmp_path / nome
    with gzip.open(caminho, "wt", encoding="utf-8") as f:
        for d in documentos:
            f.write(json.dumps(d, ensure_ascii=False) + "\n")
    return str(caminho)


def _doc(caminho="Inversores/i550.pdf", md5="a1", marca="lenze", paginas=None):
    return {
        "marca": marca,
        "caminho": caminho,
        "titulo": "i550 cabinet: manual de operação",
        "categoria": "Catálogos e manuais",
        "palavras_chave": "i550, inversor",
        "drive_id": "abc",
        "link_origem": "https://exemplo/i550",
        "md5": md5,
        "paginas": paginas
        if paginas is not None
        else [
            "Capa do manual do inversor i550 cabinet",
            "",
            "Parâmetro 0x2540: tensão do barramento CC. Proteção contra sobretensão.",
            "Dimensões do inversor i550 tamanho 1: 60 x 130 x 130 mm",
        ],
    }


def test_importa_paginas_e_pula_as_sem_texto(tmp_path):
    call_command("importar_documentos", _arquivo(tmp_path, [_doc()]))
    doc = Documento.objects.get()
    assert doc.paginas == 4 and doc.paginas_sem_texto == 1
    assert list(Pagina.objects.values_list("numero", flat=True)) == [1, 3, 4]


def test_busca_ignora_acentos_e_devolve_pagina_e_trecho(tmp_path):
    call_command("importar_documentos", _arquivo(tmp_path, [_doc()]))
    achados = buscar("protecao sobretensao")
    assert [(a["titulo"], a["pagina"]) for a in achados] == [("i550 cabinet: manual de operação", 3)]
    assert "«" in achados[0]["trecho"]
    assert buscar("i550 dimensões")[0]["pagina"] == 4


def test_busca_filtra_por_marca(tmp_path):
    omron = _doc(caminho="E3Z.pdf", marca="omron", paginas=["Sensor fotoelétrico E3Z com proteção IP67"])
    call_command("importar_documentos", _arquivo(tmp_path, [_doc(), omron]))
    assert {a["marca"] for a in buscar("proteção")} == {"lenze", "omron"}
    assert {a["marca"] for a in buscar("proteção", marca="omron")} == {"omron"}
    assert buscar("") == []


def test_ler_paginas_limita_o_trecho(tmp_path):
    paginas = [f"Página número {i} do catálogo de servoacionamentos" for i in range(1, 21)]
    call_command("importar_documentos", _arquivo(tmp_path, [_doc(paginas=paginas)]))
    doc = Documento.objects.get()
    lido = ler_paginas(doc.pk, 2, 50)
    assert [p["pagina"] for p in lido["paginas"]] == list(range(2, 2 + PAGINAS_POR_LEITURA))
    assert lido["total_de_paginas"] == 20
    assert ler_paginas(999999, 1) is None


def test_reimportar_pula_igual_troca_mudado_e_remove_ausente(tmp_path):
    call_command("importar_documentos", _arquivo(tmp_path, [_doc(), _doc(caminho="outro.pdf", md5="b1")]))
    call_command("importar_documentos", _arquivo(tmp_path, [_doc()]))  # mesmo md5: nada muda
    assert Documento.objects.count() == 2

    novo = _doc(md5="a2", paginas=["Nova revisão do manual do i550 com STO integrado"])
    call_command("importar_documentos", _arquivo(tmp_path, [novo]), "--remover-ausentes")
    doc = Documento.objects.get()
    assert doc.md5 == "a2" and doc.paginas == 1
    assert buscar("STO")[0]["pagina"] == 1
    assert buscar("sobretensão") == []


def test_sem_pagina_com_todas_as_palavras_aceita_alguma(tmp_path):
    call_command("importar_documentos", _arquivo(tmp_path, [_doc()]))
    assert [a["pagina"] for a in buscar("sobretensão encoder")] == [3]
    assert buscar('"sobretensão encoder"') == []


# ---------- chat com o Claude (cliente falso: nenhum teste chama a API) ----------

TOKEN = "Bearer " + "b" * 40


def _resp(blocos, parada):
    uso = NS(input_tokens=100, output_tokens=20, cache_read_input_tokens=50)
    return NS(content=blocos, stop_reason=parada, usage=uso)


class _ClienteFalso:
    """Primeiro pede uma busca, depois lê a página achada, depois responde citando."""

    def __init__(self, respostas):
        self.respostas = list(respostas)
        self.pedidos = []
        self.beta = NS(messages=NS(create=self._criar))

    def _criar(self, **kw):
        self.pedidos.append(kw)
        return self.respostas.pop(0)


def test_chat_busca_le_e_cita(tmp_path, settings):
    settings.ASSISTENTE_MODELO, settings.ASSISTENTE_ESFORCO = "claude-opus-5-5", "medium"
    call_command("importar_documentos", _arquivo(tmp_path, [_doc()]))
    doc_id = Documento.objects.get().pk
    cliente = _ClienteFalso(
        [
            _resp([NS(type="tool_use", id="t1", name="buscar_documentos", input={"texto": "sobretensão"})], "tool_use"),
            _resp(
                [NS(type="tool_use", id="t2", name="ler_paginas", input={"documento_id": doc_id, "inicio": 3})],
                "tool_use",
            ),
            _resp([NS(type="text", text="Proteção contra sobretensão (i550 cabinet, p. 3).")], "end_turn"),
        ]
    )
    r = chat.responder([{"papel": "usuario", "texto": "O i550 tem proteção de sobretensão?"}], TOKEN, cliente)
    assert r["resposta"].endswith("(i550 cabinet, p. 3).")
    assert [(c["titulo"], c["pagina"]) for c in r["consultados"]] == [("i550 cabinet: manual de operação", 3)]
    assert r["uso"] == {"entrada": 300, "saida": 60, "cache": 150}
    # o resultado da busca voltou ao modelo com a página certa
    resultado = json.loads(cliente.pedidos[1]["messages"][2]["content"][0]["content"])  # [pergunta, busca, resultado]
    assert resultado["paginas"][0]["pagina"] == 3
    assert cliente.pedidos[0]["model"] == "claude-opus-5-5"
    assert cliente.pedidos[0]["fallbacks"] == "default"


def test_chat_recusa_e_limite_de_voltas(settings):
    settings.ASSISTENTE_MODELO, settings.ASSISTENTE_ESFORCO = "claude-opus-5-5", "medium"
    recusa = _ClienteFalso([_resp([], "refusal")])
    assert "Não posso" in chat.responder([{"papel": "usuario", "texto": "x"}], TOKEN, recusa)["resposta"]
    busca_sem_fim = [
        _resp([NS(type="tool_use", id=f"t{i}", name="buscar_documentos", input={"texto": "x"})], "tool_use")
        for i in range(chat.MAX_VOLTAS)
    ]
    r = chat.responder([{"papel": "usuario", "texto": "x"}], TOKEN, _ClienteFalso(busca_sem_fim))
    assert "buscas demais" in r["resposta"]


def test_ferramenta_de_estoque_usa_o_token_da_pessoa(settings, monkeypatch):
    settings.FINANCEIRO_URL = "https://financeiro.exemplo"
    visto = {}

    class _R:
        def __init__(self, corpo):
            self.corpo = corpo

        def read(self):
            return self.corpo

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def abrir(pedido, timeout, context):
        visto["url"], visto["auth"] = pedido.full_url, pedido.headers["Authorization"]
        return _R(b'{"produtos": [{"codigo": "R88D-1SN02H", "disponivel": 3}], "mais": 0}')

    monkeypatch.setattr(chat.urllib.request, "urlopen", abrir)
    r = chat.executar("consultar_estoque", {"codigo": "R88D 1SN02H"}, TOKEN, [])
    assert r["produtos"][0]["disponivel"] == 3
    assert visto["url"].endswith("/api/app/bolso/estoque/busca/?q=R88D+1SN02H")
    assert visto["auth"] == TOKEN
    assert "erro" in chat.executar("ferramenta_que_nao_existe", {}, TOKEN, [])


def test_rota_exige_login_e_conversa_valida(settings, monkeypatch):
    settings.ASSISTENTE_LIGADO, settings.FINANCEIRO_URL = True, "https://financeiro.exemplo"
    c = Client()
    pergunta = {"conversa": [{"papel": "usuario", "texto": "Qual o torque do R88M-1M?"}]}
    assert c.post("/api/assistente/perguntar/", pergunta, content_type="application/json").status_code == 401

    monkeypatch.setattr(views, "quem_e", lambda token: None)
    r = c.post("/api/assistente/perguntar/", pergunta, content_type="application/json", HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 401

    monkeypatch.setattr(views, "quem_e", lambda token: {"abas": ["estoque"]})
    ruim = {"conversa": [{"papel": "assistente", "texto": "oi"}]}
    r = c.post("/api/assistente/perguntar/", ruim, content_type="application/json", HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 400

    monkeypatch.setattr(
        chat,
        "responder",
        lambda conversa, token: {"resposta": "ok", "consultados": [], "uso": {"entrada": 1, "saida": 1, "cache": 0}},
    )
    r = c.post("/api/assistente/perguntar/", pergunta, content_type="application/json", HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 200 and r.json() == {"resposta": "ok", "consultados": []}
    assert r["Cache-Control"] == "no-store"


def test_rota_desligada_sem_chave(settings):
    settings.ASSISTENTE_LIGADO = False
    r = Client().post("/api/assistente/perguntar/", {}, content_type="application/json", HTTP_AUTHORIZATION=TOKEN)
    assert r.status_code == 503


def test_consulta_tecnica_do_vendas_pede_a_chave_e_nao_usa_estoque(settings, monkeypatch):
    settings.ASSISTENTE_LIGADO, settings.CHAVE_CONSULTA_TECNICA = True, "chave-do-vendas"
    c, url = Client(), "/api/assistente/consulta-tecnica/"
    corpo = {
        "pergunta": "Equivalente Omron do servo X?",
        "contexto": "Ø32, curso 100",
        "marca": "omron",
        "email": "v@x",
    }
    assert c.post(url, corpo, content_type="application/json").status_code == 401
    errada = c.post(url, corpo, content_type="application/json", HTTP_AUTHORIZATION="Bearer outra")
    assert errada.status_code == 401
    # o token da pessoa (JWT) não abre esta rota: só a chave do Vendas
    assert c.post(url, corpo, content_type="application/json", HTTP_AUTHORIZATION=TOKEN).status_code == 401

    chave = {"HTTP_AUTHORIZATION": "Bearer chave-do-vendas"}
    for ruim in ({}, {"pergunta": ""}, {"pergunta": "x", "marca": "../x"}, {"pergunta": "x" * 4001}):
        assert c.post(url, ruim, content_type="application/json", **chave).status_code == 400

    visto = {}

    def responder(conversa, token, cliente=None, com_estoque=True, sistema=""):
        visto.update(texto=conversa[0]["texto"], token=token, com_estoque=com_estoque)
        consultado = {"documento_id": 7, "marca": "omron", "titulo": "R88D manual", "pagina": 12}
        return {"resposta": "Use o R88M.", "consultados": [consultado], "uso": {"entrada": 10, "saida": 5, "cache": 2}}

    monkeypatch.setattr(chat, "responder", responder)
    r = c.post(url, corpo, content_type="application/json", **chave)
    assert r.status_code == 200 and r["Cache-Control"] == "no-store"
    assert r.json() == {
        "resposta": "Use o R88M.",
        "fontes": [{"titulo": "R88D manual", "documento": 7, "pagina": 12, "marca": "omron"}],
        "uso": {"entrada": 10, "saida": 5},
        "pendente": False,
    }
    assert visto["com_estoque"] is False and visto["token"] == ""
    assert "Ø32, curso 100" in visto["texto"] and "Omron" in visto["texto"]


def test_consulta_tecnica_desligada_sem_chave(settings):
    settings.ASSISTENTE_LIGADO, settings.CHAVE_CONSULTA_TECNICA = True, ""
    r = Client().post("/api/assistente/consulta-tecnica/", {}, content_type="application/json")
    assert r.status_code == 503


def test_sem_estoque_a_ferramenta_some_e_nao_roda(settings):
    nomes = [f["name"] for f in chat.FERRAMENTAS_CONSULTA]
    assert "consultar_estoque" not in nomes and "buscar_documentos" in nomes
    r = chat.executar("consultar_estoque", {"codigo": "R88D"}, "", [], com_estoque=False)
    assert "erro" in r


def test_consulta_da_bes_tem_chave_propria_e_leva_as_licoes(settings, monkeypatch):
    settings.ASSISTENTE_LIGADO = True
    settings.CHAVE_CONSULTA_TECNICA, settings.CHAVE_CONSULTA_TECNICA_BES = "do-vendas", "da-bes"
    visto = []

    def responder(conversa, token, cliente=None, com_estoque=True, sistema=""):
        visto.append((conversa[0]["texto"], token, com_estoque))
        return {"resposta": "ok", "consultados": [], "uso": {"entrada": 1, "saida": 1, "cache": 0}}

    monkeypatch.setattr(chat, "responder", responder)
    c, url = Client(), "/api/assistente/consulta-tecnica/"

    def pedir(chave, **corpo):
        dados = {"pergunta": "Qual o i650?", **corpo}
        return c.post(url, dados, content_type="application/json", HTTP_AUTHORIZATION=f"Bearer {chave}")

    assert pedir("da-bes", licoes=["Conferir a furação."]).status_code == 200
    texto, token, com_estoque = visto[-1]
    assert "B&S" in texto and "- Conferir a furação." in texto and token == "" and com_estoque is False
    assert pedir("do-vendas").status_code == 200
    assert "B&S" not in visto[-1][0] and "licoes_aprovadas" not in visto[-1][0]
    for ruim in ("texto", ["x"] * 11, [""], [1], ["x" * 1501]):
        assert pedir("da-bes", licoes=ruim).status_code == 400
    # vazia, a chave da B&S não abre nada
    settings.CHAVE_CONSULTA_TECNICA_BES = ""
    assert pedir("").status_code == 401 and pedir("da-bes").status_code == 401
