from django.contrib import admin

from .models import Pessoa


@admin.register(Pessoa)
class PessoaAdmin(admin.ModelAdmin):
    """Só a lista de liberados. As contagens não aparecem aqui: quem conta e tem admin não pode vê-las."""

    list_display = ["email", "nome", "responsavel", "ativo"]
    list_editable = ["responsavel", "ativo"]
    list_filter = ["responsavel", "ativo"]
    search_fields = ["email", "nome"]
