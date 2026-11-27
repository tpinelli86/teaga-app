"""Grava o portfólio da B&S lido do site (ver `bes.py`). Os itens da B&S já estão públicos no site da própria B&S,
então entram publicados; o que sumiu do site sai do portfólio (fica marcado, não é apagado)."""

from django.db import transaction

from . import bes
from .models import EmpresaDoGrupo, ItemVitrine

_CAMPOS = [
    "codigo", "nome", "marca", "area", "grupo", "etiqueta", "descricao", "destaques", "especificacoes", "beneficios",
    "imagens", "videos", "ficha_url", "ordem",
]  # fmt: skip


@transaction.atomic
def importar(html=None):
    html = bes.baixar() if html is None else html
    itens, avisos = bes.ler_portfolio(html)  # SiteMudou interrompe antes de tocar no banco
    existentes = {i.chave: i for i in ItemVitrine.objects.filter(origem=ItemVitrine.Origem.SITE_BES)}
    vistos, novos, atualizados = set(), 0, 0
    for dados in itens:
        tipo = dados.pop("tipo", ItemVitrine.Tipo.SOLUCAO)
        item = existentes.get(dados["chave"])
        if item is None:
            ItemVitrine.objects.create(
                origem=ItemVitrine.Origem.SITE_BES, empresa=EmpresaDoGrupo.BES, tipo=tipo, publicado=True, **dados
            )
            novos += 1
        else:
            for campo in _CAMPOS:
                setattr(item, campo, dados[campo])
            item.tipo, item.fora_da_origem = tipo, False
            item.save()
            atualizados += 1
        vistos.add(dados["chave"])
    sumiram = ItemVitrine.objects.filter(origem=ItemVitrine.Origem.SITE_BES).exclude(chave__in=vistos)
    quantos_sumiram = sumiram.update(fora_da_origem=True)
    return {
        "itens": len(itens),
        "novos": novos,
        "atualizados": atualizados,
        "sumiram": quantos_sumiram,
        "avisos": avisos,
    }
