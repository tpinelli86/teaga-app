"""Inventário: contagens às cegas por pessoas diferentes, conferência do que difere e cruzamento com o Omie."""

import io
import json
import urllib.error

import pytest
from django.db import IntegrityError, transaction
from django.test import Client
from openpyxl import Workbook, load_workbook

from modules.inventario import login, planilhas, regras
from modules.inventario.models import Contagem, Inventario, Item, Pessoa

CONTAS = {n: "Bearer " + n * 30 for n in ("ana", "bia", "caio", "chefe", "fora")}


class _Resposta(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


@pytest.fixture(autouse=True)
def supabase(settings, monkeypatch):
    settings.SUPABASE_URL, settings.SUPABASE_CHAVE_PUBLICA = "https://login.exemplo", "publica"
    login._confirmados.clear()

    def abrir(pedido, timeout, context):
        assert pedido.full_url == "https://login.exemplo/auth/v1/user"
        for nome, token in CONTAS.items():
            if pedido.get_header("Authorization") == token:
                return _Resposta(
                    json.dumps({"email": f"{nome}@Exemplo.com", "email_confirmed_at": "2026-01-01"}).encode()
                )
        raise urllib.error.HTTPError(pedido.full_url, 401, "não", {}, io.BytesIO())

    monkeypatch.setattr(login.urllib.request, "urlopen", abrir)


def lista_xlsx(linhas):
    livro = Workbook()
    livro.active.title = "DIVERGÊNCIA"
    livro.active.append(["check", "CÓDIGO", "DESCRITIVO", "FORNECEDOR", "LOCALIZAÇÃO", "QTD FINAL", "CONTAGEM OMIE "])
    livro.active.append([None, "ERRADO", "aba errada", "X", "X", 1, 1])
    aba = livro.create_sheet("INVENTÁRIO")
    aba.append([None])
    aba.append([None, None, "ESTOQUE"])
    aba.append(["check", "CÓDIGO", "DESCRITIVO", "FORNECEDOR", "LOCALIZAÇÃO", "QTD FINAL", "CONTAGEM OMIE "])
    for codigo, descricao, local in linhas:
        aba.append([None, codigo, descricao, "FESTO ", local, 777, 888])
    return _bytes(livro)


def saldo_xlsx(linhas, periodo="2026 / 12"):
    livro = Workbook()
    aba = livro.active
    aba.append(["Período", "Local de Estoque (Código)", "Código do Produto", "Descrição do Produto", "Quantidade"])
    for codigo, saldo in linhas:
        aba.append([periodo, "AUT0001", codigo, f"desc {codigo}", saldo])
    return _bytes(livro)


def _bytes(livro):
    saida = io.BytesIO()
    livro.save(saida)
    saida.seek(0)
    saida.name = "planilha.xlsx"
    return saida


def pedir(quem, metodo, caminho, dados=None, **extra):
    if dados is not None and "content_type" not in extra and metodo != "arquivo":
        extra["content_type"] = "application/json"
        dados = json.dumps(dados)
    metodo = "post" if metodo == "arquivo" else metodo
    return getattr(Client(), metodo)(f"/api/inventario/{caminho}", dados, HTTP_AUTHORIZATION=CONTAS[quem], **extra)


@pytest.fixture
def inventario(db):
    for nome in ("ana", "bia", "caio"):
        Pessoa.objects.create(email=f"{nome.upper()}@exemplo.com", nome=nome)
    Pessoa.objects.create(email="chefe@exemplo.com", responsavel=True)
    r = pedir(
        "chefe",
        "arquivo",
        "lista/",
        {
            "arquivo": lista_xlsx(
                [(130801, "CON. RÁP.", "EST-FESTO-A-01"), ("AB-10", "VÁLVULA", "EST-FESTO-A-01"),
                 ("C3", "TUBO", "TEMPORARIO"), ("D4", "KIT", "PRAT-OMERON-12")]
            )
        },
    )  # fmt: skip
    assert r.status_code == 200, r.content
    assert r.json() == {"itens": 4, "locais": 3, "juntados": ["PRAT-OMERON-12 → PRAT-OMRON-12"]}
    return Inventario.objects.get()


def local(nome="EST-FESTO-A-01"):
    return Item.objects.filter(local__nome=nome).first().local


def comecar(quem, rodada, nome="EST-FESTO-A-01"):
    return pedir(quem, "post", f"locais/{local(nome).id}/iniciar/", {"rodada": rodada})


def contar(quem, rodada, quantidades, nome="EST-FESTO-A-01", incluir=()):
    c = comecar(quem, rodada, nome).json()["id"]
    ids = {i["codigo"]: i["id"] for i in pedir(quem, "get", f"contagens/{c}/").json()["itens"]}
    r = pedir(quem, "put", f"contagens/{c}/quantidades/", {"quantidades": {ids[k]: v for k, v in quantidades.items()}})
    assert r.status_code == 200, r.content
    for dados in incluir:
        r = pedir(quem, "post", f"contagens/{c}/incluir/", dados)
        assert r.status_code == 200, r.content
    r = pedir(quem, "post", f"contagens/{c}/concluir/")
    assert r.status_code == 200, r.content
    return c


# ---------- Acesso ----------


def test_so_entra_quem_esta_na_lista(inventario):
    assert pedir("fora", "get", "eu/").json()["liberado"] is False
    assert pedir("fora", "get", "locais/").status_code == 403
    assert Client().get("/api/inventario/locais/").status_code == 401
    assert Client().get("/api/inventario/locais/", HTTP_AUTHORIZATION="Bearer " + "x" * 40).status_code == 401
    Pessoa.objects.filter(email="ana@exemplo.com").update(ativo=False)
    assert pedir("ana", "get", "locais/").status_code == 403


@pytest.mark.parametrize(
    ("metodo", "caminho"),
    [("get", "resultado/"), ("get", "resultado/planilha/"), ("post", "lista/"), ("post", "saldo/"),
     ("post", "encerrar/"), ("get", "pessoas/"), ("post", "contagens/1/reabrir/"), ("post", "contagens/1/apagar/")],
)  # fmt: skip
def test_resultado_e_cargas_so_para_o_responsavel(inventario, metodo, caminho):
    assert pedir("ana", metodo, caminho).status_code == 403


def test_responsavel_libera_emails_mas_nao_cria_responsavel(inventario):
    r = pedir("chefe", "post", "pessoas/", {"email": " Fora@exemplo.com ", "responsavel": True})
    assert r.status_code == 200
    nova = Pessoa.objects.get(email="fora@exemplo.com")
    assert nova.ativo and not nova.responsavel
    assert pedir("chefe", "post", "pessoas/", {"email": "chefe@exemplo.com", "ativo": False}).status_code == 400


# ---------- Quem conta o quê ----------


def test_a_mesma_pessoa_nao_faz_as_duas_contagens_de_um_local(inventario):
    assert comecar("ana", 1).status_code == 200
    assert comecar("ana", 2).status_code == 400
    assert comecar("bia", 1).status_code == 400  # já é da Ana
    assert comecar("bia", 2).status_code == 200
    assert comecar("ana", 2, "TEMPORARIO").status_code == 200  # em outro local, pode ser a segunda
    ana = Pessoa.objects.get(email="ana@exemplo.com")
    with pytest.raises(IntegrityError), transaction.atomic():
        Contagem.objects.create(local=local("PRAT-OMRON-12"), rodada=1, pessoa=ana)
        Contagem.objects.create(local=local("PRAT-OMRON-12"), rodada=2, pessoa=ana)


def test_responsavel_nao_faz_a_primeira_nem_a_segunda(inventario):
    assert comecar("chefe", 1).status_code == 400


# ---------- Às cegas ----------


def test_quem_conta_nao_recebe_saldo_nem_a_outra_contagem(inventario):
    pedir("chefe", "arquivo", "saldo/", {"arquivo": saldo_xlsx([("130801", 54321)])})
    primeira = contar("ana", 1, {"130801": 12345, "AB-10": 0}, incluir=[{"codigo": "ZZ9", "quantidade": 67}])
    segunda = comecar("bia", 2).json()["id"]
    resposta = pedir("bia", "get", f"contagens/{segunda}/")
    corpo = resposta.content.decode()
    for segredo in ("12345", "54321", "ZZ9", "777", "888", "ana"):
        assert segredo not in corpo
    assert [i["quantidade"] for i in resposta.json()["itens"]] == [None, None]
    locais = pedir("bia", "get", "locais/")
    assert "12345" not in locais.content.decode() and "ana" not in locais.content.decode()
    assert next(x for x in locais.json()["locais"] if x["nome"] == "EST-FESTO-A-01")["itens"] == 2
    # a contagem da outra pessoa não existe para ela
    assert pedir("bia", "get", f"contagens/{primeira}/").status_code == 404
    assert pedir("bia", "put", f"contagens/{primeira}/quantidades/", {"quantidades": {}}).status_code == 404


def test_a_planilha_nao_traz_a_quantidade_final(inventario):
    campos = {f.name for f in Item._meta.get_fields()}
    assert not {"saldo", "quantidade", "qtd_final"} & campos
    assert "777" not in json.dumps(list(Item.objects.values()), default=str)


# ---------- Preenchimento ----------


def test_vazio_nao_e_zero_e_a_concluida_trava(inventario):
    c = comecar("ana", 1).json()["id"]
    a, b = (i["id"] for i in pedir("ana", "get", f"contagens/{c}/").json()["itens"])
    salvar = lambda q: pedir("ana", "put", f"contagens/{c}/quantidades/", {"quantidades": q})
    assert salvar({a: "2,5"}).status_code == 200
    r = pedir("ana", "post", f"contagens/{c}/concluir/")
    assert r.status_code == 400 and "Faltam 1" in r.json()["detail"]
    for ruim in ("-1", "abc", "NaN", "1e20", "0.0001"):
        assert salvar({b: ruim}).status_code == 400
    assert salvar({Item.objects.get(codigo="C3").id: 1}).status_code == 400  # item de outro local
    assert salvar({b: 0}).status_code == 200
    assert pedir("ana", "post", f"contagens/{c}/concluir/").status_code == 200
    assert salvar({a: 9}).status_code == 400
    assert pedir("ana", "get", f"contagens/{c}/").json()["itens"][0]["quantidade"] == 2.5


def test_fora_da_lista(inventario):
    c = comecar("ana", 1).json()["id"]
    incluir = lambda **d: pedir("ana", "post", f"contagens/{c}/incluir/", d)
    assert incluir(quantidade=1).status_code == 400
    assert "já está na lista" in incluir(codigo="ab 10", quantidade=1).json()["detail"]
    # código de outro local, digitado de outro jeito: o app reconhece e traz a descrição
    novo = incluir(codigo="c-3", quantidade=4).json()["itens"][-1]
    assert (novo["codigo"], novo["descricao"], novo["quantidade"]) == ("C3", "TUBO", 4)
    assert incluir(codigo="C3", quantidade=1).status_code == 400
    assert incluir(descricao="caixa sem etiqueta", quantidade=2).status_code == 200
    # apagar a quantidade de um incluído tira o item
    pedir("ana", "put", f"contagens/{c}/quantidades/", {"quantidades": {novo["id"]: None}})
    assert Item.objects.filter(fora_da_lista=True).count() == 1


# ---------- Conferência e resultado ----------


def test_diferenca_vai_para_conferencia_de_outra_pessoa(inventario):
    contar("ana", 1, {"130801": 5, "AB-10": 3})
    assert comecar("caio", 3).status_code == 400  # ainda não há o que conferir
    contar("bia", 2, {"130801": 5, "AB-10": 4}, incluir=[{"codigo": "NOVO", "quantidade": 2}])
    assert comecar("ana", 3).status_code == 400
    c = comecar("caio", 3).json()["id"]
    tela = pedir("caio", "get", f"contagens/{c}/")
    # só o que diferiu, sem os valores
    assert [(i["codigo"], i["quantidade"]) for i in tela.json()["itens"]] == [("AB-10", None), ("NOVO", None)]
    contar("caio", 3, {"AB-10": 4, "NOVO": 7})
    itens = {i["codigo"]: i for i in pedir("chefe", "get", "resultado/").json()["itens"]}
    assert (itens["130801"]["situacao"], itens["130801"]["final"]) == ("bateu", 5)
    assert (itens["AB-10"]["situacao"], itens["AB-10"]["final"]) == ("conferido", 4)
    assert itens["AB-10"]["contagens"] == [3, 4, 4]
    assert (itens["NOVO"]["situacao"], itens["NOVO"]["contagens"]) == ("tres_diferentes", [0, 2, 7])
    assert itens["C3"]["situacao"] == "andamento" and itens["C3"]["final"] is None


def test_cruza_com_o_omie_e_exporta(inventario):
    saldos = [("130801", 8), ("AB10", 3), ("C3", 1), ("PARADO", 6), ("ZERADO", 0)]
    r = pedir("chefe", "arquivo", "saldo/", {"arquivo": saldo_xlsx(saldos)})
    assert r.json() == {"produtos": 5, "com_saldo": 4, "periodo": "2026 / 12"}
    extra = [{"codigo": "C3", "quantidade": 2}, {"descricao": "=1+1", "quantidade": 1}]
    contar("ana", 1, {"130801": 5, "AB-10": 3}, incluir=extra)
    contar("bia", 2, {"130801": 5, "AB-10": 3}, incluir=extra)
    r = pedir("chefe", "get", "resultado/").json()
    p = {x["codigo"] or x["descricao"]: x for x in r["produtos"]}
    assert (p["130801"]["contado"], p["130801"]["saldo"], p["130801"]["desvio"]) == (5, 8, -3)
    assert p["AB-10"]["desvio"] == 0 and p["AB-10"]["codigo_omie"] == "AB10"  # casa sem o hífen
    assert p["C3"]["desvio"] is None  # também está em TEMPORARIO, que ninguém contou
    assert p["=1+1"]["sem_omie"] is True
    assert [s["codigo"] for s in r["nao_contados"]] == ["PARADO"]
    contar("ana", 1, {"C3": 0}, "TEMPORARIO")
    contar("bia", 2, {"C3": 0}, "TEMPORARIO")
    p = {x["codigo"]: x for x in pedir("chefe", "get", "resultado/").json()["produtos"]}
    assert (p["C3"]["contado"], p["C3"]["desvio"]) == (2, 1)  # soma os dois locais
    livro = load_workbook(io.BytesIO(pedir("chefe", "get", "resultado/planilha/").content))
    ajustes = [linha[:5] for linha in livro["Ajustes no Omie"].iter_rows(min_row=2, values_only=True)]
    assert ("130801", "CON. RÁP.", 5, 8, -3) in ajustes and len(ajustes) == 2
    texto = [c for c in livro["Contagens"]["C"] if c.value == "=1+1"]
    assert texto and texto[0].data_type == "s"  # não virou fórmula


def test_codigos_que_so_diferem_na_pontuacao_nao_se_somam(inventario):
    contar("ana", 1, {"C3": 2}, "TEMPORARIO")
    contar("bia", 2, {"C3": 2}, "TEMPORARIO")
    pedir("chefe", "arquivo", "saldo/", {"arquivo": saldo_xlsx([("C3", 2), ("C-3", 5)])})
    Item.objects.create(local=local("PRAT-OMRON-12"), codigo="C-3", chave="C3", descricao="outro")
    contar("ana", 1, {"D4": 0, "C-3": 9}, "PRAT-OMRON-12")
    contar("bia", 2, {"D4": 0, "C-3": 9}, "PRAT-OMRON-12")
    r = pedir("chefe", "get", "resultado/").json()
    assert {p["codigo"]: p["desvio"] for p in r["produtos"] if p["codigo"] in ("C3", "C-3")} == {"C3": 0, "C-3": 4}
    assert r["nao_contados"] == []


def test_zero_a_esquerda_que_o_excel_tira(inventario):
    pedir("chefe", "arquivo", "saldo/", {"arquivo": saldo_xlsx([("0130801", 6)])})
    contar("ana", 1, {"130801": 5, "AB-10": 0})
    contar("bia", 2, {"130801": 5, "AB-10": 0})
    r = pedir("chefe", "get", "resultado/").json()
    p = next(p for p in r["produtos"] if p["codigo"] == "130801")
    assert (p["codigo_omie"], p["desvio"], p["sem_omie"]) == ("0130801", -1, False)
    assert r["nao_contados"] == []


def test_reabrir_apagar_e_encerrar(inventario):
    c = contar("ana", 1, {"130801": 1, "AB-10": 1})
    assert pedir("chefe", "post", f"contagens/{c}/reabrir/").status_code == 200
    contar("ana", 1, {"130801": 2})
    outra = contar("bia", 2, {"130801": 3, "AB-10": 1})
    conferencia = comecar("caio", 3).json()["id"]
    assert pedir("chefe", "post", f"contagens/{outra}/apagar/").status_code == 400
    assert pedir("chefe", "post", f"contagens/{conferencia}/apagar/").status_code == 200
    assert pedir("chefe", "post", f"contagens/{outra}/apagar/").status_code == 200
    assert comecar("caio", 2).status_code == 200
    assert pedir("chefe", "post", "encerrar/", {"encerrar": True}).json() == {"aberto": False}
    assert comecar("bia", 1, "TEMPORARIO").status_code == 400
    assert pedir("chefe", "get", "resultado/").status_code == 200


def test_nova_lista_nao_apaga_contagem(inventario):
    comecar("ana", 1)
    arquivo = lista_xlsx([("X", "x", "EST-FESTO-A-01")])
    assert pedir("chefe", "arquivo", "lista/", {"arquivo": arquivo}).status_code == 400
    assert Item.objects.count() == 4


def test_planilhas_com_problema(db):
    with pytest.raises(planilhas.PlanilhaInvalida, match="repete"):
        planilhas.ler_lista(lista_xlsx([("A-1", "a", "L"), ("A1", "a", "L")]))
    with pytest.raises(planilhas.PlanilhaInvalida, match="sem localização"):
        planilhas.ler_lista(lista_xlsx([("A-1", "a", None)]))
    with pytest.raises(planilhas.PlanilhaInvalida, match="abrir"):
        planilhas.ler_lista(io.BytesIO(b"nada"))
    with pytest.raises(planilhas.PlanilhaInvalida, match="Local de Estoque"):
        planilhas.ler_saldo(lista_xlsx([("A", "a", "L")]))


def test_area_e_posicao():
    assert planilhas.area_e_posicao("EST-FESTO-B-05-CAIXA 1") == ("Estante Festo", "B-05-CAIXA 1")
    assert planilhas.area_e_posicao("PRAT-OMRON-12") == ("Prateleira Omron", "12")
    assert planilhas.area_e_posicao("TEMPORARIO") == ("Outros locais", "TEMPORARIO")


def test_token_confirmado_nao_pergunta_de_novo_e_queda_nao_e_recusa(inventario, monkeypatch):
    assert pedir("ana", "get", "locais/").status_code == 200

    def cair(*args, **kwargs):
        raise OSError

    monkeypatch.setattr(login.urllib.request, "urlopen", cair)
    assert pedir("ana", "get", "locais/").status_code == 200
    assert pedir("bia", "get", "locais/").status_code == 503


def test_quantidade_valida():
    assert regras.quantidade_valida("0") == 0
    with pytest.raises(regras.Recusado):
        regras.quantidade_valida("")
