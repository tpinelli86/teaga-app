"""API aberta do portfólio do grupo: sem login, só leitura, com limite de consultas por endereço."""

from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import consulta, fotos
from .models import EmpresaDoGrupo, ItemVitrine


class ConsultaAberta(AnonRateThrottle):
    scope = "vitrine"
    rate = "120/min"


def _aberta(view):
    view = throttle_classes([ConsultaAberta])(view)
    view = permission_classes([AllowAny])(view)
    view = authentication_classes([])(view)
    return api_view(["GET"])(view)


def _cache(resposta, segundos=300):
    resposta["Cache-Control"] = f"public, max-age={segundos}"
    return resposta


@_aberta
def inicio(request):
    return _cache(Response(consulta.inicio()))


@_aberta
def busca(request):
    empresa = request.query_params.get("empresa", "")
    if empresa and empresa not in EmpresaDoGrupo.values:
        return Response({"detail": "Empresa desconhecida."}, status=400)
    try:
        pagina = int(request.query_params.get("pagina") or 1)
    except ValueError:
        return Response({"detail": "Página inválida."}, status=400)
    q = (request.query_params.get("q") or "")[:120]
    dados = consulta.buscar(
        q,
        empresa,
        (request.query_params.get("marca") or "")[:80],
        (request.query_params.get("area") or "")[:120],
        pagina,
        (request.query_params.get("familia") or "")[:200],
    )
    return _cache(Response(dados), 120)


@_aberta
def familias(request):
    marca = (request.query_params.get("marca") or "")[:80]
    return _cache(Response({"familias": consulta.familias(marca) if marca else []}), 600)


@_aberta
def item(request, pk):
    return _cache(Response(consulta.detalhe_do_item(get_object_or_404(consulta.visiveis(), pk=pk))))


@_aberta
def fotos_autho(request):
    """Foto de cada produto da Autho (código do Omie → endereço da foto), de todo o cadastro, publicado ou não: o
    financeiro lê esta lista para gravar a foto no cadastro do Omie das bases da Autho (decisão de 28/11/2026). Só
    endereços públicos de foto dos fabricantes; nada de preço ou estoque."""
    # Foto de fabricante vai pelo endereço do próprio app, em JPEG de até 1.000 px: o Omie não baixou a da Festo
    # (certificado) nem as grandes ou em PNG da Omron. Foto posta à mão pelo comercial vai como está.
    base = request.build_absolute_uri("/api/vitrine/foto-omie/")
    fotos_ = {
        codigo: (f"{base}{pk}.jpg" if fotos.serve_para_omie(url) else url)
        for codigo, (pk, url) in consulta.fotos_autho().items()
    }
    return _cache(Response({"fotos": fotos_}), segundos=3600)


def foto_omie(request, pk):
    """A foto do produto da Autho em JPEG de até 1.000 px, para o Omie baixar. Só itens da Autho com foto de fabricante."""
    item = get_object_or_404(ItemVitrine.objects.only("imagens"), pk=pk, empresa=EmpresaDoGrupo.AUTHO)
    url = item.imagens[0] if item.imagens else ""
    try:
        dados = fotos.foto_para_omie(url)
    except fotos.FonteIndisponivel:
        raise Http404 from None
    resposta = HttpResponse(dados, content_type="image/jpeg")
    resposta["Cache-Control"] = "public, max-age=86400"
    return resposta


def foto_festo(request, numero):
    """A foto da Festo servida pelo app (para o Omie conseguir baixar). Só número de peça; nada mais passa por aqui."""
    try:
        dados = fotos.baixar_foto_festo(numero)
    except fotos.FonteIndisponivel:
        raise Http404 from None
    resposta = HttpResponse(dados, content_type="image/jpeg")
    resposta["Cache-Control"] = "public, max-age=86400"
    return resposta
