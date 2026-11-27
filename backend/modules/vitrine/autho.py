"""Produtos da Autho no portfólio aberto: cadastro de produtos do Omie (lido do financeiro, pela API dele) cruzado
com a marca e com o site do fabricante.

O cadastro das bases da Autho tem dezenas de milhares de itens (a lista inteira de Festo, Omron, Lenze e Piab). Todos
entram como candidatos, DESPUBLICADOS: a revisão do comercial escolhe o que vai ao ar, começando pelo que foi vendido
nos últimos 12 meses. A reimportação atualiza descrição, família e a sugestão de datasheet, sem mexer no que o
comercial já revisou (endereço conferido e publicação).
"""

from django.db import transaction

from . import fabricantes
from .models import EmpresaDoGrupo, ItemVitrine


def _limpar_descricao(descricao, codigo):
    """A descrição do Omie costuma repetir o código no começo ("3Z4SCASTCMB202USB CAMERA ..."): tira a repetição."""
    texto = " ".join((descricao or "").split())
    if codigo and texto.upper().startswith(codigo.upper() + " "):
        texto = texto[len(codigo) + 1 :]
    return texto


def _descontinuado(produto):
    return "DESCONTINUADO" in (produto.get("descricao") or "").upper()


def _ordem_da_base(nome_do_arquivo):
    """A Autho VP primeiro: é a base de referência do cadastro. As bases da Autho CO (GO, MT, MS) vêm depois."""
    return (0 if "AUTHO_VP" in nome_do_arquivo else 1, nome_do_arquivo)


def candidatos(cadastros, vendidos):
    """Um candidato por marca e código, juntando as bases (VP, GO, MT, MS). Só as marcas do portfólio.

    As bases nem sempre concordam: em 27/11/2026 a IHM NA57W001SV1 estava "PRODUTO DESCONTINUADO 760" na base GO e
    com a descrição certa nas outras. Vale a descrição da primeira base que não diz descontinuado (VP primeiro); o
    produto que todas as bases marcam como descontinuado não entra no portfólio.
    """
    por_chave = {}
    for nome in sorted(cadastros, key=_ordem_da_base):
        for produto in cadastros[nome].values():
            marca = fabricantes.nome_da_marca(produto.get("marca"))
            codigo = (produto.get("codigo") or "").strip()
            if marca and codigo:
                por_chave.setdefault(f"autho:{marca.lower()}:{codigo.upper()}", (marca, codigo, []))[2].append(produto)

    saida = {}
    for chave, (marca, codigo, versoes) in por_chave.items():
        ativos = [p for p in versoes if not _descontinuado(p)]
        if not ativos:
            continue
        produto = ativos[0]
        familia = next((p["familia"].strip() for p in ativos + versoes if (p.get("familia") or "").strip()), "")
        url, situacao = fabricantes.datasheet(marca, codigo)
        descricao = _limpar_descricao(produto.get("descricao"), codigo)
        saida[chave] = {
            "chave": chave,
            "codigo": codigo,
            "nome": descricao or codigo,
            "marca": marca,
            "familia": familia,
            "area": marca,
            "datasheet_url": url,
            "datasheet_situacao": situacao,
            "vendido_12m": codigo in vendidos,
        }
    return saida


_ATUALIZAVEIS = ["codigo", "nome", "marca", "familia", "area", "vendido_12m", "fora_da_origem"]


@transaction.atomic
def importar(cadastros, vendidos):
    """Grava os candidatos. `cadastros` = {base: {id: produto}}; `vendidos` = códigos vendidos nos últimos 12 meses.
    Devolve um resumo com o que mudou."""
    if not cadastros:
        return {"avisos": ["O financeiro não mandou nenhum cadastro de produtos da Autho."]}
    novos = candidatos(cadastros, vendidos)
    existentes = {i.chave: i for i in ItemVitrine.objects.filter(origem=ItemVitrine.Origem.OMIE)}

    criar, atualizar = [], []
    for chave, dados in novos.items():
        item = existentes.get(chave)
        if item is None:
            item = ItemVitrine(
                origem=ItemVitrine.Origem.OMIE, empresa=EmpresaDoGrupo.AUTHO, tipo=ItemVitrine.Tipo.PRODUTO, **dados
            )
            item.texto_busca = item.montar_texto_busca()
            criar.append(item)
            continue
        for campo in _ATUALIZAVEIS:
            setattr(item, campo, dados.get(campo, False))
        if item.datasheet_situacao != ItemVitrine.Datasheet.REVISADO:  # o que o comercial conferiu não se sobrescreve
            item.datasheet_url, item.datasheet_situacao = dados["datasheet_url"], dados["datasheet_situacao"]
        item.texto_busca = item.montar_texto_busca()
        atualizar.append(item)
    sumidos = [i for c, i in existentes.items() if c not in novos and not i.fora_da_origem]
    for item in sumidos:
        item.fora_da_origem = True
        atualizar.append(item)

    ItemVitrine.objects.bulk_create(criar, batch_size=1000)
    ItemVitrine.objects.bulk_update(
        atualizar, [*_ATUALIZAVEIS, "datasheet_url", "datasheet_situacao", "texto_busca"], batch_size=1000
    )
    return {
        "candidatos": len(novos),
        "novos": len(criar),
        "atualizados": len(atualizar) - len(sumidos),
        "sumiram": len(sumidos),
        "vendidos_12m": sum(1 for d in novos.values() if d["vendido_12m"]),
        "avisos": [],
    }
