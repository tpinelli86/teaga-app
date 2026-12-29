"""Regras do inventário: quem pode contar o quê e o cruzamento das contagens com o saldo do Omie."""

from collections import defaultdict
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import Contagem, Inventario, Item, Local, Quantidade, SaldoOmie
from .planilhas import area_e_posicao, chave_do_codigo, chave_do_item, texto

ZERO = Decimal(0)
SITUACOES = {
    "andamento": "Contagem em andamento",
    "bateu": "As duas bateram",
    "conferir": "Diferente: conferir",
    "conferido": "Conferido",
    "tres_diferentes": "Três valores diferentes",
}


class Recusado(ValueError):
    """Pedido que as regras não deixam; a mensagem vai para a tela."""


def atual():
    """O inventário aberto ou, sem nenhum, o último encerrado (para consultar o resultado)."""
    return Inventario.objects.order_by("-aberto", "-id").first()


def quantidade_valida(valor):
    try:
        q = Decimal(str(valor).strip().replace(",", "."))
    except InvalidOperation as e:
        raise Recusado("Quantidade inválida.") from e
    if not q.is_finite() or q < 0 or q >= 10**9 or q != round(q, 3):
        raise Recusado("Quantidade inválida: use um número a partir de zero, com até 3 casas.")
    return q


# ---------- Situação dos itens ----------


def _valores(local_ids):
    """{(item, rodada): quantidade} só das contagens concluídas, e as rodadas concluídas de cada local."""
    concluidas = defaultdict(set)
    for local, rodada in Contagem.objects.filter(local__in=local_ids, concluida_em__isnull=False).values_list(
        "local_id", "rodada"
    ):
        concluidas[local].add(rodada)
    valores = {
        (item, rodada): q
        for item, rodada, q in Quantidade.objects.filter(
            contagem__local__in=local_ids, contagem__concluida_em__isnull=False
        ).values_list("item_id", "contagem__rodada", "quantidade")
    }
    return valores, concluidas


def situacao(item, valores, concluidas):
    """(situação, quantidade final, [1ª, 2ª, conferência]). O que uma pessoa incluiu e a outra não achou vale zero
    para a outra: é uma diferença a conferir."""
    feitas = concluidas[item.local_id]
    q = [valores.get((item.id, r), ZERO if r < 3 and r in feitas else None) for r in (1, 2, 3)]
    if not {1, 2} <= feitas:
        return "andamento", None, q
    if q[0] == q[1]:
        return "bateu", q[0], q
    if q[2] is None:
        return "conferir", None, q
    return ("conferido" if q[2] in q[:2] else "tres_diferentes"), q[2], q


def divergentes(locais):
    """{local: [itens cuja 1ª e 2ª contagem não bateram]}, conferidos ou não."""
    ids = [local.id for local in locais]
    valores, concluidas = _valores(ids)
    prontos = [i for i in ids if {1, 2} <= concluidas[i]]
    por_local = defaultdict(list)
    for item in Item.objects.filter(local__in=prontos):
        if situacao(item, valores, concluidas)[0] != "bateu":
            por_local[item.local_id].append(item)
    return por_local


# ---------- Contar ----------


def estados(local, contagens, pessoa, tem_divergencia):
    """O que esta pessoa vê e pode em cada rodada do local. Nunca diz quem contou nem quanto."""
    minha = next((r for r in (1, 2) if r in contagens and contagens[r].pessoa_id == pessoa.id), None)
    saida = {}
    for r in (1, 2):
        c = contagens.get(r)
        if c and c.pessoa_id == pessoa.id:
            saida[r] = "minha_concluida" if c.concluida_em else "minha"
        elif c:
            saida[r] = "concluida" if c.concluida_em else "ocupada"
        else:
            saida[r] = "bloqueada" if minha or pessoa.responsavel else "livre"
    if tem_divergencia:
        c = contagens.get(3)
        if c and c.pessoa_id == pessoa.id:
            saida[3] = "minha_concluida" if c.concluida_em else "minha"
        elif c:
            saida[3] = "concluida" if c.concluida_em else "ocupada"
        else:
            saida[3] = "bloqueada" if minha else "livre"
    return saida


def lista_de_locais(inventario, pessoa):
    locais = list(inventario.locais.prefetch_related("contagens"))
    itens = defaultdict(int)
    # o que a outra pessoa incluiu fora da lista não entra na conta: entregaria que ela achou algo
    for local in Item.objects.filter(local__inventario=inventario, fora_da_lista=False).values_list(
        "local_id", flat=True
    ):
        itens[local] += 1
    diferentes = divergentes(locais)
    saida = []
    for local in locais:
        contagens = {c.rodada: c for c in local.contagens.all()}
        saida.append(
            {
                "id": local.id,
                "nome": local.nome,
                "area": local.area,
                "posicao": local.posicao,
                "itens": itens[local.id],
                "rodadas": estados(local, contagens, pessoa, bool(diferentes.get(local.id))),
                "minhas": {c.rodada: c.id for c in contagens.values() if c.pessoa_id == pessoa.id},
            }
        )
    return saida


@transaction.atomic
def iniciar(local, rodada, pessoa):
    # trava o local: dois toques ao mesmo tempo não criam a mesma rodada nem dão as duas à mesma pessoa
    local = Local.objects.select_for_update().select_related("inventario").get(pk=local.pk)
    if not local.inventario.aberto:
        raise Recusado("Este inventário foi encerrado.")
    contagens = {c.rodada: c for c in local.contagens.all()}
    precisa = bool(divergentes([local]).get(local.id))
    estado = estados(local, contagens, pessoa, precisa).get(rodada)
    if estado in ("minha", "minha_concluida"):
        return contagens[rodada]
    if estado == "livre":
        return Contagem.objects.create(local=local, rodada=rodada, pessoa=pessoa)
    if estado in ("ocupada", "concluida"):
        raise Recusado("Outra pessoa já está com esta contagem.")
    if estado is None:
        raise Recusado("Este local não tem itens para conferir.")
    if pessoa.responsavel:
        raise Recusado("O responsável vê os resultados, por isso só faz a conferência.")
    raise Recusado("Você já contou este local. A outra contagem é de outra pessoa.")


def itens_da_contagem(contagem):
    """O que quem conta pode ver: a lista da planilha e só o que ela mesma incluiu; na conferência, só o que diferiu."""
    if contagem.rodada == Contagem.CONFERENCIA:
        return divergentes([contagem.local]).get(contagem.local_id, [])
    return list(
        Item.objects.filter(local=contagem.local)
        .filter(Q(fora_da_lista=False) | Q(quantidades__contagem=contagem))
        .distinct()
    )


def gravar(contagem, quantidades):
    """{item: quantidade ou None (apaga)}. Só itens que esta contagem mostra."""
    permitidos = {i.id for i in itens_da_contagem(contagem)}
    novas, apagar = [], []
    for chave, valor in quantidades.items():
        if not str(chave).isdigit() or int(chave) not in permitidos:
            raise Recusado("Item que não é desta contagem.")
        if valor is None or str(valor).strip() == "":
            apagar.append(int(chave))
        else:
            novas.append(Quantidade(contagem=contagem, item_id=int(chave), quantidade=quantidade_valida(valor),
                                    em=timezone.now()))  # fmt: skip
    Quantidade.objects.filter(contagem=contagem, item__in=apagar).delete()
    limpar_incluidos(contagem.local)
    Quantidade.objects.bulk_create(
        novas, update_conflicts=True, unique_fields=["contagem", "item"], update_fields=["quantidade", "em"]
    )


def limpar_incluidos(local):
    """Item incluído fora da lista que ficou sem nenhuma contagem some."""
    Item.objects.filter(local=local, fora_da_lista=True, quantidades__isnull=True).delete()


def incluir(contagem, codigo, descricao, quantidade):
    if contagem.rodada == Contagem.CONFERENCIA:
        raise Recusado("Na conferência não se inclui produto novo.")
    codigo, descricao = texto(codigo).upper()[:60], texto(descricao)[:300]
    if not chave_do_codigo(codigo) and not descricao:
        raise Recusado("Informe o código ou a descrição do produto.")
    q, chave = quantidade_valida(quantidade), chave_do_item(codigo, descricao)
    item = Item.objects.filter(local=contagem.local, chave=chave).first()
    if item and not item.fora_da_lista:
        raise Recusado(f"{item.codigo} já está na lista deste local. Preencha a quantidade nele.")
    if item and item.quantidades.filter(contagem=contagem).exists():
        raise Recusado("Você já incluiu este produto. Altere a quantidade dele na lista.")
    if chave_do_codigo(codigo):
        inventario = contagem.local.inventario
        # o código exato primeiro: há códigos distintos no Omie que só diferem na pontuação
        nas_fontes = [
            Item.objects.filter(local__inventario=inventario, chave=chave, fora_da_lista=False),
            SaldoOmie.objects.filter(inventario=inventario, chave=chave),
        ]
        conhecido = next(
            (c for filtro in ({"codigo__iexact": codigo}, {}) for f in nas_fontes if (c := f.filter(**filtro).first())),
            None,
        )
        if conhecido:
            codigo, descricao = conhecido.codigo, conhecido.descricao or descricao
    if item is None:
        item = Item.objects.create(
            local=contagem.local, codigo=codigo, chave=chave, descricao=descricao, fora_da_lista=True, ordem=10**6
        )
    Quantidade.objects.create(contagem=contagem, item=item, quantidade=q)
    return item


def concluir(contagem):
    feitos = set(contagem.quantidades.values_list("item_id", flat=True))
    faltam = sum(i.id not in feitos for i in itens_da_contagem(contagem))
    if faltam:
        raise Recusado(f"Faltam {faltam} item(ns). Se não achou o produto, digite 0.")
    contagem.concluida_em = timezone.now()
    contagem.save(update_fields=["concluida_em"])


def _sem_conferencia(contagem):
    if contagem.rodada != 3 and contagem.local.contagens.filter(rodada=3).exists():
        raise Recusado("Este local já tem conferência. Apague a conferência antes de mexer nas contagens.")


def reabrir(contagem):
    _sem_conferencia(contagem)
    contagem.concluida_em = None
    contagem.save(update_fields=["concluida_em"])


def apagar(contagem):
    _sem_conferencia(contagem)
    local = contagem.local
    contagem.delete()
    limpar_incluidos(local)


# ---------- Cargas do responsável ----------


@transaction.atomic
def carregar_lista(itens, nome):
    aberto = Inventario.objects.select_for_update().filter(aberto=True).first()
    if aberto:
        if Contagem.objects.filter(local__inventario=aberto).exists():
            raise Recusado("Já há contagem neste inventário. Encerre-o antes de carregar outra lista.")
        aberto.delete()
    inventario = Inventario.objects.create(nome=nome)
    locais = {}
    for i in itens:
        if i["local"] not in locais:
            area, posicao = area_e_posicao(i["local"])
            locais[i["local"]] = Local(inventario=inventario, nome=i["local"], area=area, posicao=posicao)
    Local.objects.bulk_create(locais.values())
    Item.objects.bulk_create(
        [
            Item(local=locais[i["local"]], codigo=i["codigo"], chave=i["chave"], descricao=i["descricao"],
                 fornecedor=i["fornecedor"], localizacao_original=i["original"], ordem=i["ordem"])
            for i in itens
        ],
        batch_size=2000,
    )  # fmt: skip
    juntados = sorted({f"{i['original']} → {i['local']}" for i in itens if i["original"] != i["local"]})
    return {"itens": len(itens), "locais": len(locais), "juntados": juntados}


@transaction.atomic
def carregar_saldo(inventario, saldos, periodo):
    inventario.saldos.all().delete()
    SaldoOmie.objects.bulk_create(
        [
            SaldoOmie(inventario=inventario, codigo=c, chave=chave_do_codigo(c), descricao=d, saldo=s)
            for c, (d, s) in saldos.items()
        ],
        batch_size=5000,
    )
    inventario.saldo_periodo, inventario.saldo_em = periodo[:60], timezone.now()
    inventario.save(update_fields=["saldo_periodo", "saldo_em"])
    return {"produtos": len(saldos), "com_saldo": sum(bool(s) for _, s in saldos.values()), "periodo": periodo}


# ---------- Resultado (só o responsável) ----------


def _numero(q):
    if q is None:
        return None
    return int(q) if q == q.to_integral_value() else float(q)


def _omie(inventario):
    """(função que acha os códigos do Omie de um item, {código: (descrição, saldo)}).

    Primeiro o código exato: há produtos distintos que só diferem na pontuação. Depois sem a pontuação e, por fim, sem
    os zeros à esquerda, que o Excel tira (0202850 vira 202850), só quando sobra um candidato."""
    saldos, por_chave, sem_zeros = {}, defaultdict(list), defaultdict(list)
    for codigo, chave, descricao, saldo in inventario.saldos.order_by("codigo").values_list(
        "codigo", "chave", "descricao", "saldo"
    ):
        saldos[codigo] = (descricao, saldo)
        if chave:
            por_chave[chave].append(codigo)
            sem_zeros[chave.lstrip("0")].append(codigo)

    def procurar(item):
        if item.codigo.upper() in saldos:
            return [item.codigo.upper()]
        if item.chave in por_chave:
            return por_chave[item.chave]
        parecidos = sem_zeros.get(item.chave.lstrip("0"), [])
        return parecidos if len(parecidos) == 1 else []

    return procurar, saldos


def resultado(inventario):
    locais = list(inventario.locais.prefetch_related("contagens__pessoa"))
    nomes = {local.id: local.nome for local in locais}
    valores, concluidas = _valores(list(nomes))
    itens, produtos = [], {}
    procurar, saldos = _omie(inventario)
    for item in Item.objects.filter(local__inventario=inventario).order_by(
        "local__area", "local__posicao", "ordem", "id"
    ):
        s, final, q = situacao(item, valores, concluidas)
        if item.fora_da_lista and s == "andamento" and not any(q):
            continue  # incluído numa contagem ainda aberta: só aparece quando ela for concluída
        itens.append(
            {
                "id": item.id, "local": nomes[item.local_id], "codigo": item.codigo, "descricao": item.descricao,
                "fornecedor": item.fornecedor, "fora_da_lista": item.fora_da_lista,
                "contagens": [_numero(v) for v in q], "final": _numero(final), "situacao": s,
                "situacao_nome": SITUACOES[s],
            }
        )  # fmt: skip
        no_omie = procurar(item)
        p = produtos.setdefault(
            tuple(no_omie) or item.chave,
            {"codigo": item.codigo, "descricao": item.descricao, "contado": ZERO, "locais": [], "omie": no_omie},
        )
        p["locais"].append(nomes[item.local_id])
        p["contado"] = None if final is None or p["contado"] is None else p["contado"] + final

    carregado, usados = inventario.saldo_em is not None, set()
    for p in produtos.values():
        codigos = p.pop("omie")
        usados.update(codigos)
        saldo = sum((saldos[c][1] for c in codigos), ZERO) if carregado else None
        p["codigo_omie"] = ", ".join(codigos)
        p["sem_omie"] = carregado and not codigos
        p["desvio"] = _numero(p["contado"] - saldo) if carregado and p["contado"] is not None else None
        p["saldo"], p["contado"] = _numero(saldo), _numero(p["contado"])
    nao_contados = [
        {"codigo": c, "descricao": d, "saldo": _numero(q)} for c, (d, q) in saldos.items() if q and c not in usados
    ]
    contagens = [
        {
            "id": c.id, "local": local.nome, "rodada": c.rodada, "pessoa": str(c.pessoa),
            "concluida": c.concluida_em is not None,
        }
        for local in locais
        for c in local.contagens.all()
    ]  # fmt: skip
    return {
        "inventario": {
            "nome": inventario.nome,
            "aberto": inventario.aberto,
            "saldo_periodo": inventario.saldo_periodo,
            "saldo_em": inventario.saldo_em,
        },
        "locais": len(locais),
        "locais_prontos": sum({1, 2} <= concluidas[i] for i in nomes),
        "itens": itens,
        "produtos": list(produtos.values()),
        "nao_contados": nao_contados,
        "contagens": contagens,
    }
