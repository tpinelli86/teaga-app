"""Decisão de 28/11/2026 (Thomaz): todo o cadastro da Autho vai ao portfólio, não só o vendido em 12 meses. Publica de
uma vez o que estava em rascunho; depois disso, despublicar no admin continua valendo (a importação não republica)."""

from django.db import migrations


def publicar(apps, schema_editor):
    ItemVitrine = apps.get_model("vitrine", "ItemVitrine")
    ItemVitrine.objects.filter(empresa="autho", origem="omie", fora_da_origem=False, publicado=False).update(
        publicado=True
    )


class Migration(migrations.Migration):
    dependencies = [("vitrine", "0002_origem_grupo")]
    operations = [migrations.RunPython(publicar, migrations.RunPython.noop)]
