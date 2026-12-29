"""Inventário de estoque da Autho VP (função temporária, pedida em 29/12/2026).

Duas contagens às cegas por local, por pessoas diferentes, e uma terceira só do que não bateu. Nada daqui vai para o
Omie: o resultado sai numa planilha de ajustes para o responsável aprovar.
"""

from django.db import models
from django.db.models import Q


class Pessoa(models.Model):
    """Quem pode usar o inventário. O login é o Microsoft do app; a lista de liberados é esta, e não o financeiro."""

    email = models.EmailField("e-mail da conta Microsoft", unique=True)
    nome = models.CharField(max_length=120, blank=True)
    responsavel = models.BooleanField(
        "responsável",
        default=False,
        help_text="Vê os resultados, importa e exporta. Por isso não faz a 1ª nem a 2ª contagem, só a conferência.",
    )
    ativo = models.BooleanField("liberado", default=True)

    class Meta:
        ordering = ["email"]
        verbose_name = "pessoa liberada"
        verbose_name_plural = "pessoas liberadas"

    def save(self, *args, **kwargs):
        self.email = self.email.strip().lower()
        super().save(*args, **kwargs)

    def __str__(self):
        return self.nome or self.email


class Inventario(models.Model):
    nome = models.CharField(max_length=120)
    aberto = models.BooleanField(default=True)
    criado_em = models.DateTimeField(auto_now_add=True)
    saldo_periodo = models.CharField("período do saldo do Omie", max_length=60, blank=True)
    saldo_em = models.DateTimeField("saldo do Omie carregado em", null=True, blank=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "inventário"
        constraints = [
            models.UniqueConstraint(fields=["aberto"], condition=Q(aberto=True), name="inventario_um_aberto_por_vez")
        ]

    def __str__(self):
        return self.nome


class Local(models.Model):
    inventario = models.ForeignKey(Inventario, on_delete=models.CASCADE, related_name="locais")
    nome = models.CharField("localização", max_length=80)
    area = models.CharField("área", max_length=80)
    posicao = models.CharField("posição na área", max_length=80)

    class Meta:
        ordering = ["area", "posicao"]
        constraints = [models.UniqueConstraint(fields=["inventario", "nome"], name="inventario_local_unico")]
        verbose_name_plural = "locais"

    def __str__(self):
        return self.nome


class Item(models.Model):
    """Produto num local. Da planilha ou incluído por quem contou (`fora_da_lista`)."""

    local = models.ForeignKey(Local, on_delete=models.CASCADE, related_name="itens")
    codigo = models.CharField("código", max_length=60, blank=True)
    chave = models.CharField(max_length=320, help_text="Código sem pontuação; sem código, a descrição.")
    descricao = models.CharField("descrição", max_length=300, blank=True)
    fornecedor = models.CharField(max_length=80, blank=True)
    localizacao_original = models.CharField("localização na planilha", max_length=80, blank=True)
    ordem = models.PositiveIntegerField(default=0)
    fora_da_lista = models.BooleanField(default=False)

    class Meta:
        ordering = ["ordem", "id"]
        constraints = [models.UniqueConstraint(fields=["local", "chave"], name="inventario_item_unico_no_local")]

    def __str__(self):
        return self.codigo or self.descricao


class Contagem(models.Model):
    CONFERENCIA = 3

    local = models.ForeignKey(Local, on_delete=models.CASCADE, related_name="contagens")
    rodada = models.PositiveSmallIntegerField(choices=[(1, "1ª contagem"), (2, "2ª contagem"), (3, "Conferência")])
    pessoa = models.ForeignKey(Pessoa, on_delete=models.PROTECT, related_name="contagens")
    iniciada_em = models.DateTimeField(auto_now_add=True)
    concluida_em = models.DateTimeField("concluída em", null=True, blank=True)

    class Meta:
        ordering = ["local", "rodada"]
        constraints = [
            models.UniqueConstraint(fields=["local", "rodada"], name="inventario_uma_contagem_por_rodada"),
            # a mesma pessoa nunca faz as duas contagens de um local, nem com dois toques ao mesmo tempo
            models.UniqueConstraint(
                fields=["local", "pessoa"], condition=Q(rodada__in=[1, 2]), name="inventario_pessoa_uma_vez_no_local"
            ),
        ]
        verbose_name_plural = "contagens"


class Quantidade(models.Model):
    contagem = models.ForeignKey(Contagem, on_delete=models.CASCADE, related_name="quantidades")
    item = models.ForeignKey(Item, on_delete=models.CASCADE, related_name="quantidades")
    quantidade = models.DecimalField(max_digits=12, decimal_places=3)
    em = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["contagem", "item"], name="inventario_quantidade_unica")]


class SaldoOmie(models.Model):
    """Saldo do relatório do Omie que o responsável carrega. Nunca é enviado a quem conta."""

    inventario = models.ForeignKey(Inventario, on_delete=models.CASCADE, related_name="saldos")
    codigo = models.CharField(max_length=60)
    chave = models.CharField(max_length=60, db_index=True)
    descricao = models.CharField(max_length=300, blank=True)
    saldo = models.DecimalField(max_digits=14, decimal_places=3)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["inventario", "codigo"], name="inventario_saldo_unico")]
