"""Tela de abertura do portfólio: bloco do grupo, empresas por fundação, as 11 marcas e um catálogo por empresa."""

import pytest
from rest_framework.test import APIClient

from modules.vitrine.models import EmpresaDoGrupo, ItemVitrine

FUNDACAO = ["vallenge", "bes", "multh", "autho", "inthegra"]


def _item(chave, empresa, **campos):
    return ItemVitrine.objects.create(
        chave=chave, origem="site_bes", empresa=empresa, tipo=campos.pop("tipo", "produto"), publicado=True, **campos
    )


@pytest.fixture
def abertura(db):
    _item("bes:fax-50e", EmpresaDoGrupo.BES, nome="FAX-50E", marca="B&S", grupo="Fechamento (Braupack)")
    _item("bes:roletes", EmpresaDoGrupo.BES, nome="Transportador de roletes", marca="B&S", grupo="Esteiras (Braupack)")
    _item("bes:slipchain", EmpresaDoGrupo.BES, nome="Slipchain", marca="B&S", grupo="Carga e descarga (Joloda)")
    _item("bes:catalogo", EmpresaDoGrupo.BES, nome="Catálogo B&S 2026", marca="B&S", tipo="material")
    _item("autho:omron:1", EmpresaDoGrupo.AUTHO, nome="IHM", marca="Omron", area="Omron")
    return APIClient().get("/api/vitrine/").json()


def test_empresas_e_folders_pela_data_de_fundacao(abertura):
    assert [e["empresa"] for e in abertura["empresas"]] == FUNDACAO
    assert [f["empresa"] for f in abertura["folders"]] == ["", *FUNDACAO]  # o folder do grupo primeiro


def test_bloco_institucional_vem_do_folder_do_grupo(abertura):
    grupo = abertura["grupo"]
    assert grupo["titulo"].startswith("Um ecossistema inteligente")
    assert [h["empresa"] for h in grupo["historia"]] == FUNDACAO
    assert len(grupo["numeros"]) == 4
    assert "folder" not in grupo and "marcas" not in grupo  # cada coisa na sua seção


def test_onze_marcas_na_ordem_e_cada_uma_com_seus_itens(abertura):
    marcas = {m["nome"]: m for m in abertura["marcas"]}
    assert list(marcas) == [
        "Festo", "Fluke", "Impaqt", "Lenze", "Omron", "Qimarox", "Spirax Sarco", "Wika", "B&S", "Braupack", "Joloda",
    ]  # fmt: skip
    assert marcas["B&S"]["pagina"] == "#/empresa/bes" and marcas["B&S"]["itens"] == 3  # o catálogo não conta
    assert marcas["Braupack"]["busca"] == "braupack" and marcas["Braupack"]["itens"] == 2
    assert marcas["Joloda"]["itens"] == 1
    assert marcas["Omron"]["itens"] == 1 and marcas["Festo"]["itens"] == 0
    assert all(m["frase"] and m["sobre"] for m in marcas.values())
