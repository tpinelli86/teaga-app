"""Produtos da Autho no portfólio aberto: cadastro de produtos do Omie (lido do financeiro, pela API dele) cruzado
com a marca e com o site do fabricante.

O cadastro das bases da Autho tem dezenas de milhares de itens (a lista inteira de cada marca distribuída). Todos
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


def _ordem_da_base(nome_do_arquivo):
    """A Autho VP primeiro: é a base de referência do cadastro. As bases da Autho CO (GO, MT, MS) vêm depois."""
    return (0 if "AUTHO_VP" in nome_do_arquivo else 1, nome_do_arquivo)


def candidatos(cadastros, vendidos):
    """Um candidato por marca e código, juntando as bases (VP, GO, MT, MS). Só as marcas do portfólio.

    `cadastros`: {base: {id: produto}} ou uma sequência de (base, {id: produto}), lida uma base por vez (o cadastro
    inteiro não cabe na memória do servidor). De cada produto fica só o que o portfólio usa.

    As bases nem sempre concordam: em 27/11/2026 a IHM NA57W001SV1 estava "PRODUTO DESCONTINUADO 760" na base GO e
    com a descrição certa nas outras. Vale a descrição da primeira base que não diz descontinuado (VP primeiro); o
    produto que todas as bases marcam como descontinuado não entra no portfólio.
    """
    por_chave = {}
    for nome, produtos in cadastros.items() if isinstance(cadastros, dict) else cadastros:
        ordem = _ordem_da_base(nome)
        for produto in produtos.values():
            marca = fabricantes.nome_da_marca(produto.get("marca"))
            codigo = (produto.get("codigo") or "").strip()
            if marca and codigo:
                versao = (ordem, produto.get("descricao") or "", (produto.get("familia") or "").strip())
                por_chave.setdefault(f"autho:{marca.lower()}:{codigo.upper()}", (marca, codigo, []))[2].append(versao)

    saida = {}
    for chave, (marca, codigo, versoes) in por_chave.items():
        versoes.sort(key=lambda v: v[0])
        ativos = [v for v in versoes if "DESCONTINUADO" not in v[1].upper()]
        if not ativos:
            continue
        familia = next((v[2] for v in ativos + versoes if v[2]), "")
        url, situacao = fabricantes.datasheet(marca, codigo)
        descricao = _limpar_descricao(ativos[0][1], codigo)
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
_LER = [
    "id",
    "chave",
    *_ATUALIZAVEIS,
    "datasheet_url",
    "datasheet_situacao",
    "grupo",
    "etiqueta",
    "descricao",
    "empresa",
]
LOTE = 2000


def importar(cadastros, vendidos):
    """Grava os candidatos. `cadastros` = {base: {id: produto}} ou sequência de (base, produtos); `vendidos` = códigos
    vendidos nos últimos 12 meses. Devolve um resumo com o que mudou.

    Grava em lotes e só regrava o que mudou: o cadastro tem dezenas de milhares de itens e o servidor do app tem 512 MB.
    Cada lote é uma transação; se a leitura falhar no meio, nada é gravado (os candidatos são montados antes)."""
    novos = candidatos(cadastros, vendidos)
    if not novos:
        return {"avisos": ["O financeiro não mandou nenhum produto das marcas da Autho."]}
    del cadastros
    existentes = set(
        ItemVitrine.objects.filter(origem=ItemVitrine.Origem.OMIE).values_list("chave", flat=True).iterator()
    )
    criados = atualizados = 0
    chaves = list(novos)
    for inicio in range(0, len(chaves), LOTE):
        lote = chaves[inicio : inicio + LOTE]
        with transaction.atomic():
            atuais = {
                i.chave: i
                for i in ItemVitrine.objects.filter(origem=ItemVitrine.Origem.OMIE, chave__in=lote).only(*_LER)
            }
            criar, mudar = [], []
            for chave in lote:
                dados = novos[chave]
                item = atuais.get(chave)
                if item is None:
                    # Decisão de 28/11/2026: todo o cadastro da Autho vai ao portfólio (não só o vendido em 12 meses).
                    item = ItemVitrine(
                        origem=ItemVitrine.Origem.OMIE, empresa=EmpresaDoGrupo.AUTHO, tipo=ItemVitrine.Tipo.PRODUTO,
                        publicado=True, **dados,
                    )  # fmt: skip
                    item.texto_busca = item.montar_texto_busca()
                    criar.append(item)
                    continue
                antes = [getattr(item, c) for c in (*_ATUALIZAVEIS, "datasheet_url", "datasheet_situacao")]
                for campo in _ATUALIZAVEIS:
                    setattr(item, campo, dados.get(campo, False))
                if item.datasheet_situacao != ItemVitrine.Datasheet.REVISADO:  # o conferido pelo comercial fica
                    item.datasheet_url, item.datasheet_situacao = dados["datasheet_url"], dados["datasheet_situacao"]
                if antes != [getattr(item, c) for c in (*_ATUALIZAVEIS, "datasheet_url", "datasheet_situacao")]:
                    item.texto_busca = item.montar_texto_busca()
                    mudar.append(item)
            ItemVitrine.objects.bulk_create(criar, batch_size=500)
            ItemVitrine.objects.bulk_update(
                mudar, [*_ATUALIZAVEIS, "datasheet_url", "datasheet_situacao", "texto_busca"], batch_size=500
            )
            criados += len(criar)
            atualizados += len(mudar)
    sumidos = [c for c in existentes if c not in novos]
    sumiram = 0
    for inicio in range(0, len(sumidos), LOTE):
        sumiram += ItemVitrine.objects.filter(
            origem=ItemVitrine.Origem.OMIE, chave__in=sumidos[inicio : inicio + LOTE], fora_da_origem=False
        ).update(fora_da_origem=True)
    return {
        "candidatos": len(novos),
        "novos": criados,
        "atualizados": atualizados,
        "sumiram": sumiram,
        "vendidos_12m": sum(1 for d in novos.values() if d["vendido_12m"]),
        "avisos": [],
    }
