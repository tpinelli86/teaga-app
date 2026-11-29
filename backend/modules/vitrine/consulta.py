"""Consulta aberta do portfólio: o que qualquer pessoa vê, sem login.

Só itens publicados e ainda presentes na origem. Só os campos de vitrine: nada de quem revisou, de "vendido nos
últimos 12 meses" (é informação comercial) nem da situação interna do datasheet.
"""

import re

from django.db.models import Count, Min, Q

from . import conteudo, fotos
from .models import EmpresaDoGrupo, ItemVitrine, compactar_codigo, normalizar_busca

POR_PAGINA = 30
MAX_TERMOS = 8


def visiveis():
    return ItemVitrine.objects.filter(publicado=True, fora_da_origem=False)


def resumo_do_item(item):
    return {
        "id": item.id,
        "empresa": item.empresa,
        "empresa_nome": item.get_empresa_display(),
        "tipo": item.tipo,
        "codigo": item.codigo,
        "nome": item.nome,
        "marca": item.marca,
        "area": item.area,
        "etiqueta": item.etiqueta,
        "imagem": item.imagens[0] if item.imagens else "",
        "tem_ficha": bool(item.ficha_url or item.datasheet_url),
        "tem_video": bool(item.videos),
        # Serviço das empresas do grupo: a página da empresa mostra o começo do texto no cartão.
        **({"resumo": _resumo(item.descricao)} if item.tipo == ItemVitrine.Tipo.SERVICO else {}),
    }


def _resumo(texto, limite=150):
    texto = " ".join((texto or "").split())
    return texto if len(texto) <= limite else texto[: limite - 1].rsplit(" ", 1)[0] + "…"


def detalhe_do_item(item):
    return {
        **resumo_do_item(item),
        "familia": item.familia,
        "grupo": item.grupo,
        "descricao": item.descricao,
        "destaques": item.destaques,
        "especificacoes": item.especificacoes,
        "beneficios": item.beneficios,
        "imagens": item.imagens,
        "videos": item.videos,
        "ficha_url": item.ficha_url,
        "datasheet_url": item.datasheet_url,
        "datasheet_e_busca": item.datasheet_situacao == ItemVitrine.Datasheet.BUSCA,
        # Omron: o cliente conhece o código do catálogo, com traço (E3JK-RN13-2M); o Omie guarda sem traço.
        "codigo_catalogo": fotos.codigos_omron().get(item.codigo.upper(), "") if item.marca == "Omron" else "",
    }


def _termos(texto):
    return [t for t in normalizar_busca(texto).split() if t][:MAX_TERMOS]


SEM_FAMILIA = "-"  # valor do filtro para os itens sem família no Omie


def nome_da_familia(marca, familia):
    """O nome da família do Omie como o portfólio mostra: sem a marca na frente nem a sigla interna.

    "Fluke - POM: acessórios da Pomona" → "Acessórios da Pomona"; "Festo- Garras" → "Garras";
    "Lenze - Inversor de Frequência i500" → "Inversor de Frequência i500". Vazio → "Outros"."""
    texto = (familia or "").strip()
    if not texto:
        return "Outros"
    texto = re.sub(rf"^{re.escape(marca or '')}\s*-\s*", "", texto, flags=re.IGNORECASE)
    if ":" in texto:
        texto = texto.rsplit(":", 1)[1]
    texto = re.sub(r"^[A-Z]{2,6}\s*-\s*", "", texto.strip())  # "FIBER -Certificadores..." → "Certificadores..."
    texto = texto.strip(" -")
    return texto[:1].upper() + texto[1:] if texto else "Outros"


def familias(marca):
    """[{familia, nome, itens}] da marca, da mais cheia para a mais vazia. A família é a do Omie (a da base VP vale
    quando as bases divergem: a importação já escolhe assim); itens sem família ficam em "Outros"."""
    linhas = (
        visiveis()
        .filter(marca__iexact=marca)
        .exclude(tipo=ItemVitrine.Tipo.MATERIAL)
        .order_by()
        .values("familia")
        .annotate(n=Count("id"))
    )
    juntas = {}
    for linha in linhas:
        valor = linha["familia"] or SEM_FAMILIA
        nome = nome_da_familia(marca, linha["familia"])
        atual = juntas.setdefault(valor, {"familia": valor, "nome": nome, "itens": 0})
        atual["itens"] += linha["n"]
    return sorted(juntas.values(), key=lambda f: (f["familia"] == SEM_FAMILIA, -f["itens"], f["nome"]))


def buscar(texto="", empresa="", marca="", area="", pagina=1, familia=""):
    """Cada palavra digitada precisa aparecer no item (no texto normal ou no código sem hífens e espaços)."""
    itens = visiveis()
    if familia:
        itens = itens.filter(familia="" if familia == SEM_FAMILIA else familia)
    if empresa:
        itens = itens.filter(empresa=empresa)
    if marca:
        itens = itens.filter(marca__iexact=marca)
    if area:
        itens = itens.filter(area__iexact=area)
    for termo in _termos(texto):
        compacto = compactar_codigo(termo)
        if compacto and compacto != termo:
            itens = itens.filter(Q(texto_busca__contains=termo) | Q(texto_busca__contains=compacto))
        else:
            itens = itens.filter(texto_busca__contains=termo)
    total = itens.count()
    pagina = max(1, int(pagina or 1))
    inicio = (pagina - 1) * POR_PAGINA
    return {
        "total": total,
        "pagina": pagina,
        "paginas": max(1, -(-total // POR_PAGINA)),
        "itens": [resumo_do_item(i) for i in itens[inicio : inicio + POR_PAGINA]],
    }


def inicio():
    """O que a tela de abertura precisa: o bloco do grupo, empresas (por fundação), áreas, as marcas com a quantidade
    de itens e os catálogos."""
    base = visiveis()
    # .order_by() vazio antes de agrupar: a ordem padrão do modelo entraria no agrupamento e quebraria as contagens.
    por_empresa = {r["empresa"]: r["n"] for r in base.order_by().values("empresa").annotate(n=Count("id"))}
    areas = {}
    linhas_area = (
        base.exclude(area="")
        .exclude(tipo=ItemVitrine.Tipo.MATERIAL)  # catálogos têm lista própria
        .order_by()
        .values("empresa", "area")
        .annotate(n=Count("id"), primeira=Min("ordem"))
    )
    # Capa de cada área e de cada empresa: a primeira foto pela ordem do portfólio.
    capas = {}
    for empresa, area, imagens in base.exclude(imagens=[]).order_by("ordem").values_list("empresa", "area", "imagens"):
        if imagens:
            capas.setdefault((empresa, area), imagens[0])
            capas.setdefault((empresa, None), imagens[0])
    for r in sorted(linhas_area, key=lambda r: (r["primeira"], r["area"])):
        areas.setdefault(r["empresa"], []).append(
            {"area": r["area"], "itens": r["n"], "imagem": capas.get((r["empresa"], r["area"]), "")}
        )
    sem_catalogo = base.exclude(tipo=ItemVitrine.Tipo.MATERIAL)

    def itens_da_marca(m):
        # Marca da Autho: o campo marca. Marca de dentro de uma empresa (Braupack, Joloda): a palavra no texto do item.
        # A própria empresa (B&S): tudo o que ela tem.
        if m.get("pagina"):
            return sem_catalogo.filter(empresa=m["empresa"]).count()
        if m.get("busca"):
            return sem_catalogo.filter(empresa=m["empresa"], texto_busca__contains=normalizar_busca(m["busca"])).count()
        return sem_catalogo.filter(marca__iexact=m["nome"]).count()

    marcas = [{**m, "itens": itens_da_marca(m)} for m in conteudo.marcas()]
    materiais = [resumo_do_item(i) for i in base.filter(tipo=ItemVitrine.Tipo.MATERIAL)]
    perfis = conteudo.perfis()
    nomes = dict(EmpresaDoGrupo.choices)
    return {
        "grupo": conteudo.grupo(),
        "empresas": [
            {
                "empresa": valor,
                "nome": nomes[valor],
                "itens": por_empresa.get(valor, 0),
                "imagem": perfis.get(valor, {}).get("capa") or capas.get((valor, None), ""),
                "perfil": perfis.get(valor, {}),
                "areas": areas.get(valor, []),
            }
            for valor in conteudo.ordem_das_empresas()
        ],
        "marcas": marcas,
        "materiais": materiais,
        "folders": [{**f, "nome": f["nome"] or nomes.get(f["empresa"], "")} for f in conteudo.folders()],
    }


def fotos_autho():
    """{código do Omie: (id do item, endereço da primeira foto)} dos produtos da Autho que têm foto."""
    itens = ItemVitrine.objects.filter(empresa=EmpresaDoGrupo.AUTHO, fora_da_origem=False).exclude(imagens=[])
    return {
        codigo: (pk, imagens[0])
        for pk, codigo, imagens in itens.values_list("pk", "codigo", "imagens")
        if codigo and imagens
    }
