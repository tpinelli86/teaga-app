"""Revisão do portfólio aberto (admin). Quem revisa: o comercial de cada empresa, com acesso ao admin.

Fila sugerida para a Autho: filtrar "vendido nos últimos 12 meses" e "situação do datasheet", conferir o link,
corrigir o endereço se preciso e publicar em lote.
"""

from django.contrib import admin, messages
from django.utils import timezone

from .models import ItemVitrine


@admin.register(ItemVitrine)
class ItemVitrineAdmin(admin.ModelAdmin):
    list_display = ["nome", "codigo", "empresa", "marca", "area", "datasheet_situacao", "vendido_12m", "publicado"]
    list_filter = ["empresa", "publicado", "vendido_12m", "datasheet_situacao", "marca", "tipo", "fora_da_origem"]
    search_fields = ["codigo", "nome", "familia", "descricao"]
    list_per_page = 100
    readonly_fields = ["chave", "origem", "revisado_por", "revisado_em", "atualizado_em"]
    actions = ["publicar", "despublicar", "conferir_datasheet"]
    fieldsets = [
        (None, {"fields": ["publicado", "empresa", "tipo", "codigo", "nome", "marca", "familia", "area", "grupo", "etiqueta"]}),
        ("Material para o cliente", {"fields": ["ficha_url", "datasheet_url", "datasheet_situacao", "imagens", "videos"]}),
        ("Conteúdo", {"fields": ["descricao", "destaques", "especificacoes", "beneficios", "ordem"]}),
        ("Controle", {"fields": ["chave", "origem", "vendido_12m", "fora_da_origem", "revisado_por", "revisado_em", "atualizado_em"]}),
    ]  # fmt: skip

    def save_model(self, request, obj, form, change):
        if change and {"datasheet_url", "publicado"} & set(form.changed_data):
            obj.revisado_por, obj.revisado_em = request.user, timezone.now()
            if "datasheet_url" in form.changed_data and obj.datasheet_url:
                obj.datasheet_situacao = ItemVitrine.Datasheet.REVISADO
        super().save_model(request, obj, form, change)

    def _revisar(self, request, queryset, **campos):
        return queryset.update(revisado_por=request.user, revisado_em=timezone.now(), **campos)

    @admin.action(description="Publicar no portfólio aberto")
    def publicar(self, request, queryset):
        n = self._revisar(request, queryset.filter(fora_da_origem=False), publicado=True)
        self.message_user(request, f"{n} item(ns) publicado(s).", messages.SUCCESS)

    @admin.action(description="Tirar do portfólio aberto")
    def despublicar(self, request, queryset):
        n = self._revisar(request, queryset, publicado=False)
        self.message_user(request, f"{n} item(ns) fora do portfólio.", messages.SUCCESS)

    @admin.action(description="Marcar o datasheet como conferido")
    def conferir_datasheet(self, request, queryset):
        n = self._revisar(
            request, queryset.exclude(datasheet_url=""), datasheet_situacao=ItemVitrine.Datasheet.REVISADO
        )
        self.message_user(request, f"{n} datasheet(s) marcado(s) como conferido(s).", messages.SUCCESS)
