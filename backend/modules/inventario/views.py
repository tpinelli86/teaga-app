"""API do inventário. Tudo exige o login Microsoft; quem conta só recebe a própria contagem.

A separação às cegas é feita aqui, não na tela: a resposta de quem conta não traz saldo do Omie, a outra contagem,
quem contou nem o que a outra pessoa incluiu fora da lista.
"""

from functools import wraps

from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, authentication_classes, parser_classes, permission_classes
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from . import planilhas, regras
from .login import LoginDoInventario
from .models import Contagem, Local, Pessoa

TAMANHO_MAXIMO = 40 * 1024 * 1024  # a planilha de novembro tem 24 MB


class Logado(BasePermission):
    def has_permission(self, request, view):
        return bool(request.auth)


class Liberado(BasePermission):
    message = "Sua conta não está liberada para o inventário."

    def has_permission(self, request, view):
        return request.user is not None


class Responsavel(BasePermission):
    message = "Só o responsável pelo inventário."

    def has_permission(self, request, view):
        return request.user is not None and request.user.responsavel


def rota(metodos, permissao, leitores=(JSONParser,)):
    def decorar(f):
        @wraps(f)
        def dentro(request, *args, **kwargs):
            try:
                resposta = f(request, *args, **kwargs)
            except (regras.Recusado, planilhas.PlanilhaInvalida) as e:
                resposta = Response({"detail": str(e)}, status=400)
            resposta["Cache-Control"] = "no-store"
            return resposta

        f_ = permission_classes([permissao])(parser_classes(list(leitores))(dentro))
        return api_view(metodos)(authentication_classes([LoginDoInventario])(f_))

    return decorar


def _inventario():
    inventario = regras.atual()
    if inventario is None:
        raise regras.Recusado("Ainda não há inventário carregado.")
    return inventario


def _corpo(request):
    if not isinstance(request.data, dict):
        raise regras.Recusado("Pedido inválido.")
    return request.data


def _minha(request, pk):
    """A contagem, só se for da própria pessoa. Para qualquer outra, é como se não existisse."""
    return get_object_or_404(
        Contagem.objects.select_for_update(of=("self",)).select_related("local__inventario"),
        pk=pk,
        pessoa=request.user,
    )


def _editavel(contagem):
    if not contagem.local.inventario.aberto:
        raise regras.Recusado("Este inventário foi encerrado.")
    if contagem.concluida_em:
        raise regras.Recusado("Esta contagem já foi concluída. Para corrigir, peça ao responsável para reabrir.")


def _contagem(contagem):
    valores = dict(contagem.quantidades.values_list("item_id", "quantidade"))
    return {
        "id": contagem.id,
        "local": contagem.local.nome,
        "rodada": contagem.rodada,
        "concluida": contagem.concluida_em is not None,
        "itens": [
            {
                "id": i.id,
                "codigo": i.codigo,
                "descricao": i.descricao,
                "fornecedor": i.fornecedor,
                "fora_da_lista": i.fora_da_lista,
                "quantidade": regras._numero(valores.get(i.id)),
            }
            for i in regras.itens_da_contagem(contagem)
        ],
    }


@rota(["GET"], Logado)
def eu(request):
    pessoa, inventario = request.user, regras.atual()
    return Response(
        {
            "liberado": pessoa is not None,
            "responsavel": bool(pessoa and pessoa.responsavel),
            "nome": pessoa.nome if pessoa else "",
            "email": request.auth,
            "inventario": inventario.nome if pessoa and inventario else None,
        }
    )


# ---------- Quem conta ----------


@rota(["GET"], Liberado)
def locais(request):
    inventario = regras.atual()
    if inventario is None:
        return Response({"nome": None, "aberto": False, "locais": []})
    return Response(
        {
            "nome": inventario.nome,
            "aberto": inventario.aberto,
            "locais": regras.lista_de_locais(inventario, request.user),
        }
    )


@rota(["POST"], Liberado)
def iniciar(request, pk):
    rodada = _corpo(request).get("rodada")
    if rodada not in (1, 2, 3):
        raise regras.Recusado("Escolha a 1ª ou a 2ª contagem.")
    contagem = regras.iniciar(get_object_or_404(Local, pk=pk), rodada, request.user)
    return Response({"id": contagem.id})


@rota(["GET"], Liberado)
@transaction.atomic
def contagem(request, pk):
    return Response(_contagem(_minha(request, pk)))


@rota(["PUT"], Liberado)
@transaction.atomic
def quantidades(request, pk):
    c, dados = _minha(request, pk), _corpo(request).get("quantidades")
    _editavel(c)
    if not isinstance(dados, dict):
        raise regras.Recusado("Pedido inválido.")
    regras.gravar(c, dados)
    return Response({"salvos": len(dados)})


@rota(["POST"], Liberado)
@transaction.atomic
def incluir(request, pk):
    c, dados = _minha(request, pk), _corpo(request)
    _editavel(c)
    regras.incluir(c, dados.get("codigo"), dados.get("descricao"), dados.get("quantidade"))
    return Response(_contagem(c))


@rota(["POST"], Liberado)
@transaction.atomic
def concluir(request, pk):
    c = _minha(request, pk)
    _editavel(c)
    regras.concluir(c)
    return Response({"concluida": True})


# ---------- Responsável ----------


@rota(["GET"], Responsavel)
def resultado(request):
    return Response(regras.resultado(_inventario()))


@rota(["GET"], Responsavel)
def exportar(request):
    inventario = _inventario()
    resposta = HttpResponse(
        planilhas.exportar(regras.resultado(inventario)),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    resposta["Content-Disposition"] = f'attachment; filename="inventario-{timezone.localdate():%Y-%m-%d}.xlsx"'
    return resposta


def _arquivo(request):
    arquivo = request.FILES.get("arquivo")
    if arquivo is None:
        raise regras.Recusado("Escolha a planilha.")
    if arquivo.size > TAMANHO_MAXIMO:
        raise regras.Recusado("Planilha grande demais (máximo de 40 MB).")
    return arquivo


@rota(["POST"], Responsavel, [MultiPartParser])
def carregar_lista(request):
    nome = str(request.data.get("nome") or "").strip()[:120] or f"Inventário de {timezone.localdate():%m/%Y}"
    return Response(regras.carregar_lista(planilhas.ler_lista(_arquivo(request)), nome))


@rota(["POST"], Responsavel, [MultiPartParser])
def carregar_saldo(request):
    inventario = _inventario()
    return Response(regras.carregar_saldo(inventario, *planilhas.ler_saldo(_arquivo(request))))


@rota(["POST"], Responsavel)
@transaction.atomic
def mexer_na_contagem(request, pk, acao):
    c = get_object_or_404(Contagem.objects.select_for_update(of=("self",)).select_related("local__inventario"), pk=pk)
    if not c.local.inventario.aberto:
        raise regras.Recusado("Este inventário foi encerrado.")
    (regras.reabrir if acao == "reabrir" else regras.apagar)(c)
    return Response({"feito": True})


@rota(["POST"], Responsavel)
def encerrar(request):
    inventario = _inventario()
    inventario.aberto = not _corpo(request).get("encerrar", True)
    inventario.save(update_fields=["aberto"])
    return Response({"aberto": inventario.aberto})


@rota(["GET", "POST"], Responsavel)
def pessoas(request):
    """Liberar e bloquear quem conta. Tornar alguém responsável é só pelo /admin/."""
    if request.method == "POST":
        dados = _corpo(request)
        email = str(dados.get("email") or "").strip().lower()
        if "@" not in email or len(email) > 254 or " " in email:
            raise regras.Recusado("E-mail inválido.")
        pessoa = Pessoa.objects.filter(email=email).first() or Pessoa(email=email)
        if pessoa.responsavel:
            raise regras.Recusado("O acesso do responsável muda só pelo /admin/.")
        if "nome" in dados:
            pessoa.nome = str(dados["nome"] or "").strip()[:120]
        pessoa.ativo = bool(dados.get("ativo", True))
        pessoa.save()
    return Response(list(Pessoa.objects.values("email", "nome", "responsavel", "ativo")))
