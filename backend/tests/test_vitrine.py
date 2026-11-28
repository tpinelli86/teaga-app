"""Portfólio do grupo aberto (app, entrega 1): leitura do site da B&S, candidatos da Autho e consulta sem login."""

import gzip
import json

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from modules.vitrine import autho, bes, fabricantes, financeiro, importacao_bes
from modules.vitrine.literal_js import LiteralInvalido, ler_literal, ler_variavel
from modules.vitrine.models import EmpresaDoGrupo, ItemVitrine

# Página fictícia no formato do site da B&S: lista de áreas, vídeos extras, ficha trocada e item acrescentado por código.
PAGINA = """<html><script>
var IM='img/';
var GB=['Menos manuseio.','Suporte depois da partida.'];
var CATS=[
 {id:'encaixotamento', n:'Encaixotamento automático', subs:[
   {id:'formacao', t:'Formação de caixa', d:'Armadoras.', tag:'Família'},
   {id:'arm-1', parent:'formacao', t:"ARM-1", tag:'Armadora', d:"Forma a caixa e sela o fundo.",
    img:[IM+'arm-1.jpg', "img/arm-1b.jpg"], facts:[["10 /min", "caixas por minuto"]],
    specs:[["Capacidade", "10 caixas por minuto"]], bens:GB, pdf:'fichas/arm-1.pdf',
    vids:[['ARM-1 · Vídeo','','https://youtu.be/AAA111','AAA111']],},
 ]},
 {id:'paletizacao', n:'Paletização', subs:[
   {id:'robo', t:'Robotizado', d:'Robô KUKA.', img:['img/robo.jpg']},
   {id:'mesa', t:'Mesa de giro', d:'Gira o pallet.'},
 ]},
];
var VD={"arm-1": [["Estudo de caso", "", "https://youtu.be/BBB222", "BBB222"], ["Repetido", "", "x", "AAA111"],
  ["Fabricante", "", "https://vimeo.com/1058199983"], ["Animação", "41 MB"]]};
  var rob=F('robo');
  rob.pdf='fichas/robo-padrao.pdf';
  var pal=catById('paletizacao');
  var i=pal.subs.indexOf(rob);
  pal.subs.splice(i+1,0,{id:'cartesiano',t:'Cartesiano',d:'Festo.',img:[IM+'cart.jpg'],pdf:'fichas/cartesiano.pdf'});
  var link='catalogo/Catalogo-BS-2026.pdf'; var outra='fichas/mesa.pdf';
</script></html>"""


def test_literal_js_le_dados_sem_executar_codigo():
    assert ler_literal("{a:1, 'b':[\"x\", 'y',], c:true, d:null, e:-2.5}")[0] == {
        "a": 1, "b": ["x", "y"], "c": True, "d": None, "e": -2.5,
    }  # fmt: skip
    assert ler_variavel("var X = ['img/'+'a.jpg'];", "X") == ["img/a.jpg"]
    with pytest.raises(LiteralInvalido):
        ler_literal("{a: alert(1)}")  # chamada de função não é dado
    with pytest.raises(LiteralInvalido):
        ler_literal("{a: 1 + 2}")  # conta não é dado: só a junção de textos
    with pytest.raises(LiteralInvalido):
        ler_literal("{a: `x${y}`}")


def test_le_o_portfolio_da_bes_com_fichas_videos_e_ajustes():
    itens, avisos = bes.ler_portfolio(PAGINA)
    por_chave = {i["chave"]: i for i in itens}
    arm = por_chave["bes:arm-1"]
    assert arm["area"] == "Encaixotamento automático" and arm["grupo"] == "Formação de caixa"
    assert arm["imagens"] == ["https://bes.com.br/img/arm-1.jpg", "https://bes.com.br/img/arm-1b.jpg"]
    assert arm["ficha_url"] == "https://bes.com.br/fichas/arm-1.pdf"
    assert arm["videos"][:2] == [
        {"titulo": "ARM-1 · Vídeo", "youtube": "AAA111"},
        {"titulo": "Estudo de caso", "youtube": "BBB222"},
    ]  # sem repetir o vídeo
    assert arm["videos"][2:] == [{"titulo": "Fabricante", "vimeo": "1058199983"}]  # arquivo não publicado fica de fora
    assert arm["beneficios"] == ["Menos manuseio.", "Suporte depois da partida."]
    assert por_chave["bes:robo"]["ficha_url"] == "https://bes.com.br/fichas/robo-padrao.pdf"  # ficha trocada no código
    assert por_chave["bes:cartesiano"]["area"] == "Paletização"  # item acrescentado no código
    assert por_chave["bes:cartesiano"]["imagens"] == ["https://bes.com.br/img/cart.jpg"]
    assert por_chave["bes:mesa"]["ficha_url"] == "https://bes.com.br/fichas/mesa.pdf"  # ficha com o mesmo nome do item
    assert por_chave["bes:catalogo/Catalogo-BS-2026.pdf"]["tipo"] == "material"
    assert avisos == []


def test_site_sem_a_lista_de_areas_para_a_importacao():
    with pytest.raises(bes.SiteMudou):
        bes.ler_portfolio("<html>em manutenção</html>")


@pytest.mark.django_db
def test_importacao_bes_publica_atualiza_e_marca_o_que_saiu_do_site():
    r = importacao_bes.importar(PAGINA)
    assert r["novos"] == 6 and ItemVitrine.objects.filter(publicado=True).count() == 6
    pagina_sem_mesa = PAGINA.replace("{id:'mesa', t:'Mesa de giro', d:'Gira o pallet.'},", "").replace(
        "var outra='fichas/mesa.pdf';", ""
    )
    r = importacao_bes.importar(pagina_sem_mesa.replace("Forma a caixa e sela o fundo.", "Texto novo."))
    assert r["novos"] == 0 and r["sumiram"] == 1
    assert ItemVitrine.objects.get(chave="bes:arm-1").descricao == "Texto novo."
    assert ItemVitrine.objects.get(chave="bes:mesa").fora_da_origem


def test_datasheet_pela_regra_da_marca():
    assert fabricantes.datasheet("FESTO", "19208") == (
        "https://www.festo.com/br/pt/a/download-document/datasheet/19208",
        "pagina",
    )
    assert fabricantes.datasheet("Festo", "PRD00566") == ("", "sem")  # código interno, não é da Festo
    url, situacao = fabricantes.datasheet("OMRON", "NA57W001SV1")
    assert situacao == "busca" and url.endswith("search?q=NA57W001SV1")
    assert fabricantes.datasheet("LENZE", "16128696") == ("", "sem")
    assert fabricantes.nome_da_marca(" omron ") == "Omron" and fabricantes.nome_da_marca("FLUKE") == "Fluke"
    assert fabricantes.nome_da_marca("SPIRAXSARCO") == "Spirax Sarco" == fabricantes.nome_da_marca("Spirax Sarco")
    assert fabricantes.nome_da_marca("QUIMAROX") == "Qimarox"
    assert fabricantes.nome_da_marca("PIAB") is None  # a Autho não distribui mais a Piab


def _cadastro(**produtos):
    return {"produtos_omie_AUTHO_VP.json": produtos}


@pytest.mark.django_db
def test_candidatos_da_autho_entram_despublicados_e_a_revisao_nao_se_perde():
    cadastros = {
        "produtos_omie_AUTHO_VP.json": {
            "1": {
                "codigo": "19208",
                "descricao": "CIL.NORMALIZADO DSNU-20-25-P-A",
                "marca": "FESTO",
                "familia": "Festo",
            },
            "2": {"codigo": "NA57W001SV1", "descricao": "NA57W001SV1 IHM 7 POLEGADAS", "marca": "Omron", "familia": ""},
            "3": {"codigo": "3665111", "descricao": "TESTADOR", "marca": "PIAB", "familia": ""},
        },
        "produtos_omie_AUTHO_CO_GO.json": {
            "9": {
                "codigo": "19208",
                "descricao": "CIL.NORMALIZADO DSNU-20-25-P-A",
                "marca": "FESTO",
                "familia": "Festo",
            },
        },
    }
    r = autho.importar(cadastros, vendidos={"19208"})
    assert r["candidatos"] == 2 and r["novos"] == 2 and r["vendidos_12m"] == 1  # Piab fora; VP e GO juntos
    ihm = ItemVitrine.objects.get(chave="autho:omron:NA57W001SV1")
    assert not ihm.publicado and ihm.nome == "IHM 7 POLEGADAS"  # sem repetir o código no nome
    ihm.datasheet_url, ihm.datasheet_situacao, ihm.publicado = "https://exemplo.omron/na5", "revisado", True
    ihm.save()

    r = autho.importar(
        {"produtos_omie_AUTHO_VP.json": dict(list(cadastros["produtos_omie_AUTHO_VP.json"].items())[1:])}, set()
    )
    ihm.refresh_from_db()
    assert ihm.publicado and ihm.datasheet_url == "https://exemplo.omron/na5"  # a reimportação não desfaz a revisão
    assert r["sumiram"] == 1 and ItemVitrine.objects.get(chave="autho:festo:19208").fora_da_origem


def test_descricao_da_base_que_nao_diz_descontinuado():
    cadastros = {
        "produtos_omie_AUTHO_CO_GO.json": {
            "1": {
                "codigo": "NA57W001SV1",
                "descricao": "PRODUTO DESCONTINUADO 760",
                "marca": "Omron",
                "familia": "Omron - Control",
            },
            "2": {"codigo": "G7SA3A3BDC24", "descricao": "PRODUTO DESCONTINUADO G7SA-3A3B DC24", "marca": "OMRON"},
        },
        "produtos_omie_AUTHO_VP.json": {
            "3": {
                "codigo": "NA57W001SV1",
                "descricao": "INTERFACE HOMEM MAQUINA 7 POLEGADAS",
                "marca": "OMRON",
                "familia": "",
            },
            "4": {"codigo": "G7SA3A3BDC24", "descricao": "PRODUTO DESCONTINUADO G7SA-3A3B DC24", "marca": "OMRON"},
        },
    }
    saida = autho.candidatos(cadastros, set())
    assert list(saida) == ["autho:omron:NA57W001SV1"]  # descontinuado em todas as bases não entra
    ihm = saida["autho:omron:NA57W001SV1"]
    assert ihm["nome"] == "INTERFACE HOMEM MAQUINA 7 POLEGADAS" and ihm["familia"] == "Omron - Control"


@pytest.mark.django_db
def test_importa_a_autho_pelo_financeiro(settings, monkeypatch):
    settings.FINANCEIRO_URL, settings.FINANCEIRO_CHAVE_APP = "https://financeiro.exemplo", "chave-de-teste"
    pedidos = []

    class Resposta:
        def __init__(self, corpo):
            self.corpo = gzip.compress(corpo)
            self.headers = {"Content-Encoding": "gzip"}

        def read(self):
            return self.corpo

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def abrir(pedido, timeout, context):
        pedidos.append(pedido)
        if pedido.full_url.endswith("/vendidos/"):
            corpo = {"vendidos_12m": ["543306"]}
        else:  # a lista já vem consolidada pelo financeiro: uma linha por marca e código
            corpo = {
                "campos": ["codigo", "descricao", "marca", "familia"],
                "produtos": [
                    ["543306", "Cilindro compacto", "FESTO", "Festo - Atuadores"],
                    ["E39F1", "PRODUTO DESCONTINUADO", "OMRON", ""],
                    ["X1", "Ventosa", "PIAB", ""],
                ],
            }
        return Resposta(json.dumps(corpo).encode())

    monkeypatch.setattr(financeiro.urllib.request, "urlopen", abrir)
    cadastros, vendidos = financeiro.produtos_autho()
    assert [p.full_url for p in pedidos] == [
        "https://financeiro.exemplo/api/app/produtos-autho/",
        "https://financeiro.exemplo/api/app/produtos-autho/vendidos/",
    ]
    assert pedidos[0].get_header("Authorization") == "Bearer chave-de-teste"
    assert pedidos[0].get_header("Accept-encoding") == "gzip"
    r = autho.importar(cadastros, vendidos)
    assert r["candidatos"] == 1 and r["vendidos_12m"] == 1  # descontinuado e Piab fora
    item = ItemVitrine.objects.get(codigo="543306")
    assert not item.publicado and item.familia == "Festo - Atuadores"


def test_sem_conexao_com_o_financeiro_a_importacao_avisa(settings):
    settings.FINANCEIRO_URL, settings.FINANCEIRO_CHAVE_APP = "", ""
    with pytest.raises(financeiro.FinanceiroIndisponivel):
        financeiro.produtos_autho()
    with pytest.raises(financeiro.FinanceiroIndisponivel):
        financeiro.ler_resposta({"itens": []})


@pytest.fixture
def portfolio(db):
    importacao_bes.importar(PAGINA)
    ItemVitrine.objects.create(
        chave="autho:omron:NA57W001SV1", origem="omie", empresa=EmpresaDoGrupo.AUTHO, tipo="produto",
        codigo="NA57W001SV1", nome="IHM colorida de 7 polegadas", marca="Omron", area="Omron", publicado=True,
        vendido_12m=True, datasheet_url="https://industrial.omron.eu/en/search?q=NA57W001SV1", datasheet_situacao="busca",
    )  # fmt: skip
    ItemVitrine.objects.create(
        chave="autho:festo:19208", origem="omie", empresa=EmpresaDoGrupo.AUTHO, tipo="produto", codigo="19208",
        nome="Atuador DSNU-20-25-P-A", marca="Festo", area="Festo", publicado=False,
    )  # fmt: skip


def test_consulta_aberta_funciona_sem_login(portfolio):
    cliente = APIClient()
    r = cliente.get("/api/vitrine/")
    assert r.status_code == 200
    empresas = {e["empresa"]: e for e in r.json()["empresas"]}
    assert empresas["bes"]["itens"] == 6 and empresas["autho"]["itens"] == 1  # o despublicado não conta
    assert [a["area"] for a in empresas["bes"]["areas"]][:2] == ["Encaixotamento automático", "Paletização"]
    assert empresas["bes"]["areas"][0]["imagem"] == "https://bes.com.br/img/arm-1.jpg"  # capa: primeira foto da área
    assert empresas["bes"]["imagem"] == "https://bes.com.br/img/arm-1.jpg"
    assert r.json()["materiais"][0]["nome"] == "Catálogo B&S 2026"
    assert r["Cache-Control"].startswith("public")


def test_busca_acha_o_codigo_com_ou_sem_hifens_e_ignora_acento(portfolio):
    cliente = APIClient()
    for termo in ("NA5-7W001S-V1", "na57w001sv1", "ihm omron"):
        itens = cliente.get("/api/vitrine/busca/", {"q": termo}).json()["itens"]
        assert [i["codigo"] for i in itens] == ["NA57W001SV1"], termo
    assert cliente.get("/api/vitrine/busca/", {"q": "formacao"}).json()["total"] >= 1  # "Formação" sem acento
    assert cliente.get("/api/vitrine/busca/", {"q": "DSNU"}).json()["total"] == 0  # despublicado não aparece
    assert cliente.get("/api/vitrine/busca/", {"empresa": "autho"}).json()["total"] == 1
    assert cliente.get("/api/vitrine/busca/", {"empresa": "xyz"}).status_code == 400


def test_detalhe_nao_expoe_dado_interno(portfolio):
    cliente = APIClient()
    ihm = ItemVitrine.objects.get(codigo="NA57W001SV1")
    dados = cliente.get(f"/api/vitrine/itens/{ihm.id}/").json()
    assert dados["datasheet_e_busca"] is True
    for interno in (
        "vendido_12m",
        "revisado_por",
        "revisado_em",
        "chave",
        "publicado",
        "datasheet_situacao",
        "texto_busca",
    ):
        assert interno not in dados
    festo = ItemVitrine.objects.get(codigo="19208")
    assert cliente.get(f"/api/vitrine/itens/{festo.id}/").status_code == 404  # despublicado


def test_usuario_logado_ve_o_mesmo_portfolio(portfolio):
    """A consulta aberta não muda com login: nada interno aparece nem para a Direção."""
    usuario = get_user_model().objects.create_user("diretor")
    cliente = APIClient()
    cliente.force_authenticate(usuario)
    assert cliente.get("/api/vitrine/busca/", {"q": "DSNU"}).json()["total"] == 0


@pytest.mark.django_db
def test_conteudo_do_grupo_entra_publicado_e_o_perfil_vai_na_abertura():
    from modules.vitrine import conteudo

    r = conteudo.importar()
    assert r["novos"] > 0 and r["sumiram"] == 0
    usinagem = ItemVitrine.objects.get(chave="grupo:multh:usinagem")
    assert usinagem.publicado and usinagem.tipo == "servico" and usinagem.especificacoes  # equipamentos da Multh
    assert conteudo.importar()["novos"] == 0  # rodar de novo não duplica

    dados = {"empresas": {"multh": {"itens": [{"nome": "Roletes"}]}}}
    assert conteudo.importar(dados)["sumiram"] > 0  # o que saiu do arquivo sai do portfólio, sem apagar
    assert ItemVitrine.objects.get(chave="grupo:multh:usinagem").fora_da_origem

    empresas = {e["empresa"]: e for e in APIClient().get("/api/vitrine/").json()["empresas"]}
    marcas = [m["nome"] for m in empresas["autho"]["perfil"]["marcas"]]
    assert len(marcas) == 8 and "Piab" not in marcas and "Wika" in marcas
    assert empresas["multh"]["perfil"]["frase"] and "itens" not in empresas["multh"]["perfil"]


@pytest.mark.django_db
def test_folders_de_todas_as_empresas_e_texto_dos_servicos_na_abertura(settings):
    from pathlib import Path

    from modules.vitrine import conteudo

    conteudo.importar()
    dados = APIClient().get("/api/vitrine/").json()
    folders = {f["empresa"]: f for f in dados["folders"]}
    assert set(folders) == {"", "bes", "autho", "multh", "inthegra", "vallenge"}  # "" é o folder do grupo
    assert folders[""]["nome"] == "Grupo Teagá" and folders["multh"]["nome"] == "Multh"
    publico = Path(settings.BASE_DIR).parent / "frontend" / "public"
    for f in folders.values():  # o PDF existe de verdade no que o app publica
        assert (publico / f["url"].lstrip("/")).is_file(), f["url"]

    vallenge = {e["empresa"]: e for e in dados["empresas"]}["vallenge"]["perfil"]
    assert vallenge["manifesto"]["texto"] and len(vallenge["areas"]) == 4
    servicos = APIClient().get("/api/vitrine/busca/", {"empresa": "vallenge"}).json()["itens"]
    assert len(servicos) == 13 and all(i["resumo"] and i["imagem"].startswith("/empresas/") for i in servicos)
    assert len({i["imagem"] for i in servicos}) == 13  # uma foto por serviço, sem repetir
    for i in servicos:
        assert (publico / i["imagem"].lstrip("/")).is_file(), i["imagem"]


@pytest.mark.django_db
def test_fotos_da_festo_pela_lista_do_servidor_sem_trocar_a_foto_do_comercial():
    from modules.vitrine import fotos

    lista = (
        '<pre><A HREF="/public/PNEUMATIC/SOFTWARE_SERVICE/Pictures/pic/19208.jpg">19208.jpg</A>'
        '<A HREF="/public/PNEUMATIC/SOFTWARE_SERVICE/Pictures/pic/184588.JPG">184588.JPG</A></pre>'
    )
    assert fotos.numeros_com_foto_festo(lista) == {"19208", "184588"}
    with pytest.raises(fotos.FonteIndisponivel):
        fotos.numeros_com_foto_festo("<html>manutenção</html>")

    def festo(codigo, **extra):
        return ItemVitrine.objects.create(
            chave=f"autho:festo:{codigo}", origem="omie", empresa="autho", tipo="produto", codigo=codigo,
            nome=codigo, marca="Festo", area="Festo", **extra,
        )  # fmt: skip

    cilindro, sem_foto = festo("19208"), festo("PRD00566")
    manual = festo("184588", imagens=["https://exemplo.com/foto-do-comercial.jpg"])
    r = fotos.aplicar_festo({"19208", "184588"})
    assert r == {"com_foto": 1, "mudaram": 1}
    cilindro.refresh_from_db(), sem_foto.refresh_from_db(), manual.refresh_from_db()
    assert cilindro.imagens == [f"{fotos.FESTO_PASTA}19208.jpg"]
    assert sem_foto.imagens == [] and manual.imagens == ["https://exemplo.com/foto-do-comercial.jpg"]
    assert fotos.aplicar_festo(set())["mudaram"] == 1  # foto que sumiu do servidor sai do item


BUSCA_OMRON = """<main><aside class="highlight"><div class="content"><div class="searched-product">
<h3><a href="/en/products/e3jk">E3JK series</a></h3>
<a href="/en/products/e3jk"><img loading="lazy" alt="E3JK" src="https://x.tinifycdn.com/images/e3jk_prod.jpg?resize.method=fit&amp;resize.width=194&amp;resize.height=194" /></a>
<li><a href="https://industrial.omron.eu/en/downloads/document.1-std.lang.all">Datasheet</a></li></div></aside>
<img src="https://x.tinifycdn.com/downloads/latest/datasheet/en/thumb/e3jk_datasheet_en.jpg"></main>"""


@pytest.mark.django_db
def test_omron_pelo_codigo_com_hifens_do_nome_e_serie_conferida():
    from modules.vitrine import fotos

    assert fotos.modelo_omron("E3JKRN132M", "SENSOR E3JK-RN13-2M RETRORREFLEXIVO") == "E3JK-RN13-2M"
    assert fotos.modelo_omron("E3JKRN132M", "SENSOR FOTOELETRICO") == ""
    # de-para da lista de preços da Omron (só os códigos, sem preço)
    assert fotos.modelo_omron("NA57W001SV1", "INTERFACE HOMEM MAQUINA") == "NA5-7W001S-V1"

    # cada valor é o mesmo código, só com traço/espaço/parênteses: nenhum outro dado da planilha vem junto
    def compacto(t):
        return "".join(ch for ch in t if ch.isalnum())

    assert all(compacto(v) == compacto(k) for k, v in fotos.codigos_omron().items())
    serie = fotos.serie_omron(BUSCA_OMRON)
    assert serie["serie"] == "E3JK series" and "resize.width=600" in serie["imagem"]
    # o link do quadro pede login: vale o PDF público com o nome da miniatura
    assert serie["datasheet"] == "https://files.omron.eu/downloads/latest/datasheet/en/e3jk_datasheet_en.pdf"
    assert fotos.serie_omron("<html>sem resultado</html>") is None

    def omron(codigo, nome, **extra):
        return ItemVitrine.objects.create(
            chave=f"autho:omron:{codigo}", origem="omie", empresa="autho", tipo="produto", codigo=codigo, nome=nome,
            marca="Omron", area="Omron", publicado=True, **extra,
        )  # fmt: skip

    pelo_nome = omron("E3JKRN132M", "SENSOR E3JK-RN13-2M")
    pelo_codigo = omron("E3JKRR122M", "SENSOR SEM CODIGO")  # série E3JK começa o código: vale
    outra_serie = omron("E39R1S", "ESPELHO")  # a busca aproximada devolveu E3JK: não vale
    revisado = omron("E3JKX", "E3JK-X", datasheet_url="https://ok.pdf", datasheet_situacao="revisado")
    consultas = []

    def ler(q):
        consultas.append(q)
        return BUSCA_OMRON

    r = fotos.aplicar_omron(ler=ler, pausa=0)
    assert r["com_foto"] == 3 and "E3JK-RN13-2M" in consultas and "E3JKRN132M" not in consultas
    for i in (pelo_nome, pelo_codigo, outra_serie, revisado):
        i.refresh_from_db()
    assert pelo_nome.imagens == [serie["imagem"]] and pelo_nome.datasheet_url == serie["datasheet"]
    assert pelo_codigo.imagens and outra_serie.imagens == []
    assert revisado.imagens and revisado.datasheet_url == "https://ok.pdf"  # o revisado pelo comercial fica
