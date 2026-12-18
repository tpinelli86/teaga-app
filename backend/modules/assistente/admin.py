from django.contrib import admin

from .models import Documento


@admin.register(Documento)
class DocumentoAdmin(admin.ModelAdmin):
    list_display = ["titulo", "marca", "categoria", "paginas", "paginas_sem_texto", "importado_em"]
    list_filter = ["marca"]
    search_fields = ["titulo", "caminho", "palavras_chave"]
    readonly_fields = [f.name for f in Documento._meta.fields]

    def has_add_permission(self, request):
        return False  # entra só pelo comando importar_documentos
