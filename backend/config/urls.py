from django.contrib import admin
from django.urls import include, path

from modules.assistente import views as assistente
from modules.bolso import vendas as bolso_vendas
from modules.bolso import views as bolso
from modules.core.views import saude
from modules.vitrine import views as vitrine

admin.site.site_header = "App do Grupo Teagá"
admin.site.site_title = "App Teagá"
admin.site.index_title = "Portfólio e cadastros"

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/saude/", saude, name="saude"),
    # Portfólio do grupo, aberto (sem login): só leitura, só itens publicados.
    path("api/vitrine/", vitrine.inicio, name="vitrine-inicio"),
    path("api/vitrine/busca/", vitrine.busca, name="vitrine-busca"),
    path("api/vitrine/familias/", vitrine.familias, name="vitrine-familias"),
    path("api/vitrine/itens/<int:pk>/", vitrine.item, name="vitrine-item"),
    path("api/vitrine/fotos-autho/", vitrine.fotos_autho, name="vitrine-fotos-autho"),
    path("api/vitrine/foto-festo/<str:numero>.jpg", vitrine.foto_festo, name="vitrine-foto-festo"),
    path("api/vitrine/foto-omie/<int:pk>.jpg", vitrine.foto_omie, name="vitrine-foto-omie"),
    # Financeiro no bolso (com login Microsoft): só repassa leituras ao financeiro, com o token da pessoa.
    path("api/bolso/configuracao/", bolso.configuracao, name="bolso-configuracao"),
    path("api/financeiro/<path:caminho>", bolso.repassar, name="bolso-repassar"),
    # Inventário de estoque (temporário): login Microsoft e lista própria de liberados; grava só no banco deste app.
    path("api/inventario/", include("modules.inventario.urls")),
    # Aba Assistente: repassa ao assistente do Vendas (o único), com o token da pessoa e X-Canal: app.
    path("api/vendas/<path:caminho>", bolso_vendas.repassar, name="bolso-vendas"),
    # Assistente técnico (com login Microsoft): documentos dos fabricantes e estoque, pela API da Anthropic.
    path("api/assistente/perguntar/", assistente.perguntar, name="assistente-perguntar"),
    path("api/assistente/consulta-tecnica/", assistente.consulta_tecnica, name="assistente-consulta-tecnica"),
    path("api/assistente/festo/", assistente.festo_sinal, name="assistente-festo"),
]
