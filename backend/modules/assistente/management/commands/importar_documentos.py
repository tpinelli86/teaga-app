"""Carrega no banco o texto extraído dos documentos (arquivo .jsonl.gz do scripts/extrair_documentos.py).

Cada linha é um documento: marca, caminho, título, metadados e a lista com o texto de cada página. Documento já
importado com o mesmo md5 é pulado; com md5 diferente, as páginas são trocadas. O arquivo tem dados dos fabricantes
(uso interno): não versionar.

    python manage.py importar_documentos ~/teaga-dados/omron.jsonl.gz [--remover-ausentes]
"""

import gzip
import json

from django.core.management.base import BaseCommand
from django.db import transaction

from modules.assistente.busca import atualizar_busca
from modules.assistente.marcas import valida
from modules.assistente.models import Documento, Pagina

LOTE = 2000


def _limpar(texto):
    return (texto or "").replace("\x00", " ").strip()


class Command(BaseCommand):
    help = "Carrega o texto dos documentos dos fabricantes (jsonl.gz) para a busca do assistente."

    def add_arguments(self, parser):
        parser.add_argument("arquivo")
        parser.add_argument(
            "--remover-ausentes",
            action="store_true",
            help="apaga do banco os documentos da marca que não estão no arquivo",
        )

    def handle(self, arquivo, remover_ausentes=False, **_):
        marcas, vistos = set(), set()
        novos = trocados = iguais = paginas = 0
        with gzip.open(arquivo, "rt", encoding="utf-8") as f:
            for numero_linha, linha in enumerate(f, 1):
                d = json.loads(linha)
                if not valida(d["marca"]):
                    raise ValueError(f"linha {numero_linha}: marca desconhecida {d['marca']!r}")
                marcas.add(d["marca"])
                vistos.add((d["marca"], d["caminho"]))
                existente = Documento.objects.filter(marca=d["marca"], caminho=d["caminho"]).first()
                if existente and existente.md5 and existente.md5 == d.get("md5"):
                    iguais += 1
                    continue
                paginas += self._gravar(d, existente)
                if existente:
                    trocados += 1
                else:
                    novos += 1
        removidos = 0
        if remover_ausentes:
            for doc in Documento.objects.filter(marca__in=marcas).only("marca", "caminho"):
                if (doc.marca, doc.caminho) not in vistos:
                    doc.delete()
                    removidos += 1
        self.stdout.write(
            f"Documentos: {novos} novos, {trocados} atualizados, {iguais} sem mudança, {removidos} removidos; "
            f"{paginas} páginas com texto gravadas."
        )

    @transaction.atomic
    def _gravar(self, d, existente):
        textos = [_limpar(t) for t in d.get("paginas", [])]
        campos = {
            "titulo": (d.get("titulo") or d["caminho"])[:300],
            "categoria": (d.get("categoria") or "")[:200],
            "palavras_chave": d.get("palavras_chave") or "",
            "drive_id": d.get("drive_id") or "",
            "link_origem": (d.get("link_origem") or "")[:1000],
            "paginas": len(textos),
            "paginas_sem_texto": sum(1 for t in textos if len(t) < 20),
            "md5": d.get("md5") or "",
        }
        if existente:
            for chave, valor in campos.items():
                setattr(existente, chave, valor)
            existente.save()
            existente.paginas_texto.all().delete()
            doc = existente
        else:
            doc = Documento.objects.create(marca=d["marca"], caminho=d["caminho"], **campos)
        novas = [Pagina(documento=doc, numero=i, texto=t) for i, t in enumerate(textos, 1) if len(t) >= 20]
        Pagina.objects.bulk_create(novas, batch_size=LOTE)
        atualizar_busca([doc.pk])
        return len(novas)
