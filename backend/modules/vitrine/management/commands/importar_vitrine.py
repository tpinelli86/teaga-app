"""Importa o portfólio aberto: B&S pelo site e candidatos da Autho pelo cadastro do Omie, lido do financeiro.

python manage.py importar_vitrine --bes
python manage.py importar_vitrine --bes --arquivo /caminho/pagina-bes.html        # sem baixar (teste)
python manage.py importar_vitrine --autho                                         # pela API do financeiro
python manage.py importar_vitrine --autho --arquivo-autho /caminho/produtos.json  # mesmo formato, de um arquivo
python manage.py importar_vitrine --grupo                                         # serviços de conteudo/grupo.json
python manage.py importar_vitrine --fotos                                         # fotos da Festo (ver fotos.py)
python manage.py importar_vitrine --fotos-omron                                   # foto e datasheet da série Omron
"""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from modules.vitrine import autho, bes, conteudo, financeiro, fotos, importacao_bes


class Command(BaseCommand):
    help = "Importa o portfólio aberto do grupo (B&S pelo site, Autho pelo cadastro do Omie lido do financeiro)."

    def add_arguments(self, parser):
        parser.add_argument("--bes", action="store_true", help="Lê o site bes.com.br.")
        parser.add_argument("--arquivo", help="Com --bes: lê a página salva em disco em vez de baixar.")
        parser.add_argument("--autho", action="store_true", help="Lê o cadastro de produtos da Autho no financeiro.")
        parser.add_argument("--arquivo-autho", help="Com --autho: lê o JSON salvo em disco em vez de pedir à API.")
        parser.add_argument("--fotos", action="store_true", help="Fotos dos produtos Festo (servidor da Festo).")
        parser.add_argument(
            "--fotos-omron",
            action="store_true",
            help="Foto e datasheet da série nos itens Omron publicados (um pedido por item: alguns minutos).",
        )
        parser.add_argument(
            "--grupo", action="store_true", help="Serviços da Multh, Inthegra e Vallenge (conteudo/grupo.json)."
        )

    def handle(self, *args, **o):
        if not (o["bes"] or o["autho"] or o["grupo"] or o["fotos"] or o["fotos_omron"]):
            raise CommandError("Diga o que importar: --bes, --autho, --grupo, --fotos, --fotos-omron (pode juntar).")
        if o["grupo"]:
            r = conteudo.importar()
            self.stdout.write(f"Grupo: {r['novos']} novos, {r['atualizados']} atualizados, {r['sumiram']} saíram.")
        if o["bes"]:
            html = Path(o["arquivo"]).read_text(encoding="utf-8") if o["arquivo"] else None
            try:
                r = importacao_bes.importar(html)
            except bes.SiteMudou as e:
                raise CommandError(str(e)) from None
            self.stdout.write(
                f"B&S: {r['itens']} itens ({r['novos']} novos, {r['atualizados']} atualizados, {r['sumiram']} saíram do site)."
            )
            for aviso in r["avisos"]:
                self.stdout.write(self.style.WARNING(f"  {aviso}"))
        if o["autho"]:
            try:
                if o["arquivo_autho"]:
                    dados = json.loads(Path(o["arquivo_autho"]).read_text(encoding="utf-8"))
                    cadastros, vendidos = financeiro.ler_resposta(dados)
                else:
                    cadastros, vendidos = financeiro.produtos_autho()
            except financeiro.FinanceiroIndisponivel as e:
                raise CommandError(str(e)) from None
            r = autho.importar(cadastros, vendidos)
            for aviso in r.get("avisos", []):
                self.stdout.write(self.style.WARNING(aviso))
            if "candidatos" in r:
                self.stdout.write(
                    f"Autho: {r['candidatos']} candidatos ({r['novos']} novos, {r['atualizados']} atualizados, "
                    f"{r['sumiram']} saíram do cadastro); {r['vendidos_12m']} vendidos nos últimos 12 meses."
                )
        if o["fotos"]:  # depois da Autho: as fotos entram nos itens que a importação acabou de criar
            try:
                r = fotos.aplicar_festo(fotos.numeros_com_foto_festo())
            except fotos.FonteIndisponivel as e:
                raise CommandError(str(e)) from None
            self.stdout.write(f"Fotos Festo: {r['com_foto']} itens com foto ({r['mudaram']} mudaram).")
        if o["fotos_omron"]:
            r = fotos.aplicar_omron()
            self.stdout.write(
                f"Omron: {r['com_foto']} itens com foto da série ({r['mudaram']} mudaram, {r['falhas']} buscas falharam)."
            )
