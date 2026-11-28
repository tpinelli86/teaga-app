"""Conteúdo das empresas do grupo que não vem de cadastro: perfil de cada empresa (frase, números, contato, capa, as
marcas da Autho) e os serviços da Multh, da Inthegra e da Vallenge.

A fonte é `conteudo/grupo.json`, montado com o texto dos folders oficiais (SharePoint Branding, pasta Folders) e dos
sites das empresas. É conteúdo revisável: quem quiser mudar um texto edita o arquivo e roda
`importar_vitrine --grupo` (o início do servidor já roda). Os serviços entram publicados, como os da B&S: o texto já é
público nos folders e sites.
"""

import json
import re
import unicodedata
from functools import cache
from pathlib import Path

from django.db import transaction

from .models import EmpresaDoGrupo, ItemVitrine

ARQUIVO = Path(__file__).with_name("conteudo") / "grupo.json"
_CAMPOS = ["nome", "area", "etiqueta", "descricao", "beneficios", "especificacoes", "imagens", "ordem"]


@cache
def _ler(caminho=ARQUIVO):
    return json.loads(Path(caminho).read_text(encoding="utf-8"))


def perfis():
    """{empresa: perfil} sem a lista de serviços (que vira item do portfólio)."""
    return {e: {k: v for k, v in p.items() if k != "itens"} for e, p in _ler()["empresas"].items()}


def folders():
    """Folders oficiais em PDF (servidos pelo próprio app, em /folders/): o do grupo primeiro, depois o de cada empresa."""
    dados = _ler()
    lista = []
    if dados.get("grupo", {}).get("folder"):
        lista.append(
            {"empresa": "", "nome": dados["grupo"].get("nome", "Grupo Teagá"), "url": dados["grupo"]["folder"]}
        )
    for empresa, perfil in dados["empresas"].items():
        if perfil.get("folder"):
            lista.append({"empresa": empresa, "nome": perfil.get("nome", ""), "url": perfil["folder"]})
    return lista


def _slug(texto):
    texto = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", texto).strip("-")


@transaction.atomic
def importar(dados=None):
    dados = _ler() if dados is None else dados
    existentes = {i.chave: i for i in ItemVitrine.objects.filter(origem=ItemVitrine.Origem.GRUPO)}
    vistos, novos, atualizados = set(), 0, 0
    for empresa, perfil in dados["empresas"].items():
        if empresa not in EmpresaDoGrupo.values:
            continue
        for ordem, servico in enumerate(perfil.get("itens", []), start=1):
            chave = f"grupo:{empresa}:{_slug(servico['nome'])}"
            valores = {
                campo: servico.get(campo, [] if campo in ("beneficios", "especificacoes", "imagens") else "")
                for campo in _CAMPOS
            }
            valores["ordem"] = ordem
            item = existentes.get(chave)
            if item is None:
                ItemVitrine.objects.create(
                    chave=chave,
                    origem=ItemVitrine.Origem.GRUPO,
                    empresa=empresa,
                    tipo=ItemVitrine.Tipo.SERVICO,
                    marca="",
                    publicado=True,
                    **valores,
                )
                novos += 1
            else:
                for campo, valor in valores.items():
                    setattr(item, campo, valor)
                item.fora_da_origem = False
                item.save()
                atualizados += 1
            vistos.add(chave)
    sumiram = ItemVitrine.objects.filter(origem=ItemVitrine.Origem.GRUPO).exclude(chave__in=vistos)
    return {"novos": novos, "atualizados": atualizados, "sumiram": sumiram.update(fora_da_origem=True)}
