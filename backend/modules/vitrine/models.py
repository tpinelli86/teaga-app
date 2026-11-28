"""Portfólio do grupo, aberto ao público (app do Grupo Teagá, entrega 1, decisão de 27/11/2026).

Aqui fica o que o vendedor mostra ao cliente: máquinas e soluções da B&S (lidas do site), produtos de revenda da Autho
(cadastro do Omie cruzado com o site do fabricante) e, depois, as capacidades e serviços das outras empresas.

Regra de ouro: tudo o que está nesta tabela pode ir para a internet. Nada de estoque, preço, custo, cliente ou dado do
financeiro. Um item só aparece na consulta aberta quando `publicado` está marcado; os produtos da Autho entram
desmarcados e só aparecem depois da revisão do comercial (decisão 1 da proposta: começar só com os revisados).
"""

import re
import unicodedata

from django.conf import settings
from django.db import models


class EmpresaDoGrupo(models.TextChoices):
    BES = "bes", "B&S"
    AUTHO = "autho", "Autho"
    MULTH = "multh", "Multh"
    INTHEGRA = "inthegra", "Inthegra"
    VALLENGE = "vallenge", "Vallenge"


def _sem_acento(texto):
    return "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")


def normalizar_busca(texto):
    """Minúsculas e sem acento. É o que a busca compara dos dois lados."""
    return _sem_acento(texto or "").lower()


def compactar_codigo(texto):
    """Só letras e números: `NA5-7W001S-V1`, `NA5 7W001S V1` e `NA57W001SV1` viram a mesma coisa. O código do Omie
    nem sempre tem os hífens do catálogo do fabricante (caso da IHM Omron de 27/11/2026)."""
    return re.sub(r"[^0-9a-z]", "", normalizar_busca(texto))


class ItemVitrine(models.Model):
    class Tipo(models.TextChoices):
        SOLUCAO = "solucao", "Máquina ou solução"
        PRODUTO = "produto", "Produto de revenda"
        SERVICO = "servico", "Serviço ou capacidade"
        MATERIAL = "material", "Catálogo ou material"

    class Origem(models.TextChoices):
        SITE_BES = "site_bes", "Site da B&S"
        OMIE = "omie", "Cadastro do Omie"
        MANUAL = "manual", "Cadastrado à mão"
        GRUPO = "grupo", "Folders e sites do grupo"

    class Datasheet(models.TextChoices):
        SEM = "sem", "Sem datasheet"
        PAGINA = "pagina", "Página do produto no fabricante (pela regra da marca)"
        BUSCA = "busca", "Busca pelo código no site do fabricante"
        REVISADO = "revisado", "Endereço conferido pelo comercial"

    chave = models.CharField(
        max_length=160, unique=True,
        help_text="Identifica o item na origem e evita duplicar na reimportação: bes:<id do site> ou autho:<marca>:<código>.",
    )  # fmt: skip
    origem = models.CharField(max_length=10, choices=Origem.choices)
    empresa = models.CharField("empresa do grupo", max_length=10, choices=EmpresaDoGrupo.choices)
    tipo = models.CharField(max_length=10, choices=Tipo.choices)
    codigo = models.CharField("código", max_length=80, blank=True)
    nome = models.CharField(max_length=300)
    marca = models.CharField(max_length=80, blank=True)
    familia = models.CharField("família", max_length=160, blank=True)
    area = models.CharField(
        "área", max_length=120, blank=True, help_text="Ex.: Encaixotamento automático, Paletização."
    )
    grupo = models.CharField(
        max_length=160, blank=True, help_text="Agrupamento dentro da área (no site da B&S, o item pai)."
    )
    etiqueta = models.CharField(max_length=120, blank=True, help_text="Frase curta sobre o tipo do item.")
    descricao = models.TextField("descrição", blank=True)
    destaques = models.JSONField(default=list, blank=True, help_text='[["8 a 10 /min", "caixas por minuto"], ...]')
    especificacoes = models.JSONField("especificações", default=list, blank=True, help_text='[["Capacidade", "..."]]')
    beneficios = models.JSONField("benefícios", default=list, blank=True)
    imagens = models.JSONField(default=list, blank=True, help_text="Endereços completos das imagens.")
    videos = models.JSONField(default=list, blank=True, help_text='[{"titulo": "...", "youtube": "<id>"}]')
    ficha_url = models.URLField("ficha técnica", max_length=500, blank=True)
    datasheet_url = models.URLField("datasheet do fabricante", max_length=500, blank=True)
    datasheet_situacao = models.CharField(
        "situação do datasheet", max_length=10, choices=Datasheet.choices, default=Datasheet.SEM
    )
    vendido_12m = models.BooleanField(
        "vendido nos últimos 12 meses", default=False,
        help_text="Só para a fila de revisão: ajuda a publicar primeiro o que o comercial realmente vende.",
    )  # fmt: skip
    ordem = models.PositiveIntegerField(default=0, help_text="Ordem de exibição dentro da empresa (a do site).")
    publicado = models.BooleanField(default=False, help_text="Só itens publicados aparecem no portfólio aberto.")
    fora_da_origem = models.BooleanField(
        "sumiu da origem", default=False,
        help_text="A última importação não encontrou mais o item (saiu do site ou do cadastro). Não aparece no portfólio.",
    )  # fmt: skip
    revisado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    revisado_em = models.DateTimeField(null=True, blank=True)
    texto_busca = models.TextField(editable=False, blank=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["empresa", "ordem", "nome"]
        indexes = [
            models.Index(fields=["publicado", "fora_da_origem", "empresa"]),
            models.Index(fields=["marca"]),
        ]
        verbose_name = "item do portfólio aberto"
        verbose_name_plural = "itens do portfólio aberto"

    def __str__(self):
        return f"{self.get_empresa_display()} · {self.codigo or self.nome}"

    def montar_texto_busca(self):
        partes = [
            self.codigo,
            self.nome,
            self.marca,
            self.familia,
            self.area,
            self.grupo,
            self.etiqueta,
            self.descricao,
        ]
        partes += [self.get_empresa_display()]
        normal = normalizar_busca(" ".join(p for p in partes if p))
        # O código e as palavras do nome também entram compactados, para achar "NA5-7W001S-V1" digitando "na57w001sv1".
        compactos = {compactar_codigo(p) for p in re.split(r"\s+", f"{self.codigo} {self.nome}") if p}
        return f"{normal} {' '.join(sorted(c for c in compactos if c))}"

    def save(self, *args, **kwargs):
        self.texto_busca = self.montar_texto_busca()
        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            kwargs["update_fields"] = {*update_fields, "texto_busca"}
        super().save(*args, **kwargs)
