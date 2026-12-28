"""A pergunta ao assistente da Festo (27/12/2026). A Festo não tem API: quem pergunta é a extensão do Chrome da Autho, com
a sessão de quem está logado (nenhuma senha passa por aqui). O Técnico deixa a pergunta na fila; a extensão, que fala com
o Vendas, busca a fila e devolve a resposta pelo Vendas.

Uma pergunta por vez e só quando alguém pergunta. O assistente da Festo recusa referência de concorrente: vão só as
características, e o código recusa a pergunta que cite outra marca.
"""

import re
import time
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from .models import PerguntaFesto, SinalFesto

VIVA = timedelta(seconds=150)  # a extensão dá sinal a cada poucos segundos; o alarme do Chrome é de um minuto
VENCE = timedelta(minutes=10)  # pergunta que ninguém buscou
PRESA = timedelta(minutes=4)  # entregue e sem resposta: a aba foi fechada
RECENTE = timedelta(hours=2)
PASSO = 1.5
MAX_TEXTO = 1500

CONCORRENTES = re.compile(
    r"\b(SMC|Parker|Norgren|IMI|Camozzi|Metal\s?Work|Bosch|Rexroth|Aventics|Airtac|CKD|Numatics|Bimba|Pneumax|"
    r"Univer|Emerson|Asco|Schunk|Zimmer|Dover|Werk\s?-?Schott|Wayle|Hafner|Janatics|Koganei|Mindman|Chelic|Piab|"
    r"Schmalz|Coval|THK|Hiwin|Igus|Omron|Lenze|Siemens|Rockwell|Allen[- ]?Bradley|SEW|Yaskawa|Mitsubishi|Beckhoff)\b",
    re.IGNORECASE,
)


def estado(agora=None):
    """{"ativa", "aviso"}: há um Chrome com a extensão nova ligado e, pelo que se sabe, logado na Festo?"""
    agora = agora or timezone.now()
    s = SinalFesto.objects.filter(pk=1).first()
    if s is None or s.visto_em < agora - VIVA:
        return {"ativa": False, "aviso": "Nenhum computador está com a extensão da Festo ligada agora."}
    if not s.logada:
        return {"ativa": False, "aviso": "A extensão está ligada, mas a conta da Festo saiu: é preciso entrar de novo."}
    return {"ativa": True, "aviso": ""}


def perguntar(texto, sistema="", espera=50):
    """O resultado para o modelo. Espera até `espera` segundos; depois disso a resposta fica guardada para a próxima."""
    texto = re.sub(r"\s+", " ", str(texto or "")).strip()
    if not texto or len(texto) > MAX_TEXTO:
        return {"erro": f"Escreva a pergunta em até {MAX_TEXTO} letras."}
    if m := CONCORRENTES.search(texto):
        return {
            "erro": f'A Festo recusa referência de outra marca, e a pergunta cita "{m[0]}". Reescreva só com as '
            "características (função, diâmetro, curso, norma, amortecimento, pressão, sensor)."
        }
    agora = timezone.now()
    p = (
        PerguntaFesto.objects.filter(texto__iexact=texto, pedida_em__gte=agora - RECENTE)
        .exclude(situacao="falha")
        .last()
    )
    if p is None:
        e = estado(agora)
        if not e["ativa"]:
            return {"situacao": "fora", "aviso": e["aviso"]}
        p = PerguntaFesto.objects.create(texto=texto, sistema=sistema[:20])
    fim = time.monotonic() + max(0, espera)
    while p.situacao in ("pendente", "entregue") and time.monotonic() < fim:
        time.sleep(PASSO)
        p.refresh_from_db()
    if p.situacao == "respondida":
        return {"situacao": "respondida", "resposta": p.resposta, "fontes": p.fontes}
    if p.situacao == "falha":
        return {"situacao": "fora", "aviso": p.erro}
    return {
        "situacao": "pendente",
        "aviso": "A Festo ainda está respondendo. A resposta fica guardada: peça de novo em um minuto.",
    }


def recentes():
    """O que a Festo respondeu nas últimas horas: quem volta depois do "ainda está respondendo" acha a resposta aqui."""
    return [
        {"pergunta": p.texto, "resposta": p.resposta[:3000], "fontes": p.fontes}
        for p in PerguntaFesto.objects.filter(
            situacao="respondida", respondida_em__gte=timezone.now() - timedelta(minutes=30)
        ).order_by("-respondida_em")[:4]
    ]


@transaction.atomic
def sinal(logada, versao="", respostas=()):
    """A extensão deu sinal: grava o que ela trouxe e devolve a próxima pergunta (no máximo uma)."""
    agora = timezone.now()
    for r in respostas:
        p = PerguntaFesto.objects.select_for_update().filter(pk=r["id"], situacao__in=("pendente", "entregue")).first()
        if p is None:
            continue
        p.resposta, p.fontes, p.erro = r["resposta"], r["fontes"], r["erro"]
        p.situacao, p.respondida_em = ("falha" if r["erro"] or not r["resposta"] else "respondida"), agora
        if p.situacao == "falha" and not p.erro:
            p.erro = "A Festo não trouxe resposta."
        p.save()
    SinalFesto.objects.update_or_create(pk=1, defaults={"visto_em": agora, "logada": logada, "versao": versao[:20]})
    PerguntaFesto.objects.filter(situacao="entregue", entregue_em__lt=agora - PRESA).update(
        situacao="falha", erro="A Festo não respondeu a tempo.", respondida_em=agora
    )
    PerguntaFesto.objects.filter(situacao="pendente", pedida_em__lt=agora - VENCE).update(
        situacao="falha", erro="Nenhum computador buscou a pergunta a tempo.", respondida_em=agora
    )
    if PerguntaFesto.objects.filter(situacao="entregue").exists():
        return []
    p = PerguntaFesto.objects.select_for_update(skip_locked=True).filter(situacao="pendente").order_by("pk").first()
    if p is None:
        return []
    p.situacao, p.entregue_em = "entregue", agora
    p.save(update_fields=["situacao", "entregue_em"])
    return [{"id": p.pk, "texto": p.texto}]
