from django.urls import path, re_path

from . import views

urlpatterns = [
    path("eu/", views.eu),
    path("locais/", views.locais),
    path("locais/<int:pk>/iniciar/", views.iniciar),
    path("contagens/<int:pk>/", views.contagem),
    path("contagens/<int:pk>/quantidades/", views.quantidades),
    path("contagens/<int:pk>/incluir/", views.incluir),
    path("contagens/<int:pk>/concluir/", views.concluir),
    path("resultado/", views.resultado),
    path("resultado/planilha/", views.exportar),
    path("lista/", views.carregar_lista),
    path("saldo/", views.carregar_saldo),
    re_path(r"^contagens/(?P<pk>\d+)/(?P<acao>reabrir|apagar)/$", views.mexer_na_contagem),
    path("encerrar/", views.encerrar),
    path("pessoas/", views.pessoas),
]
