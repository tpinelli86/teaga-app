"""Assistente técnico: o texto dos documentos dos fabricantes, página por página, para buscar e citar.

Origem (decisões do Thomaz, dez/2026): o repositório é o Google Drive dele, pasta "Assistente Tecnico".
- Lenze: base de conhecimento da Lenze Brasil para parceiros (copiada pelo scripts/copiar_lenze_akb.py);
- Omron: o compartilhamento que a Omron fez para a B&S no Showpad (scripts/copiar_omron_showpad.py);
- Festo: poucos catálogos; o resto a Festo responde pelo assistente dela, pela extensão do Chrome (festo.py);
- as outras marcas (27/12/2026): os manuais guardados na tela Marcas da B&S (scripts/manuais_para_o_tecnico.py de lá).

O texto é extraído fora do servidor (scripts/extrair_documentos.py) e entra pelo comando importar_documentos. Só
quem entrou com a conta da empresa consulta (nada disto vai para o portfólio aberto). Nenhum preço, custo ou cliente.
"""

from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.search import SearchVectorField
from django.db import models

from .marcas import nome


class Documento(models.Model):
    marca = models.CharField(max_length=20, help_text="Apelido da marca (marcas.py).")
    caminho = models.CharField(
        max_length=500, help_text="Caminho do arquivo dentro da pasta da marca no Drive (identifica o documento)."
    )
    titulo = models.CharField(max_length=300)
    categoria = models.CharField(max_length=200, blank=True, help_text="Categoria e subcategoria na origem.")
    palavras_chave = models.TextField(blank=True, help_text="Palavras-chave dadas pelo fabricante na origem.")
    drive_id = models.CharField(max_length=100, blank=True, help_text="Id do arquivo no Google Drive.")
    link_origem = models.URLField(max_length=1000, blank=True, help_text="Onde o fabricante publica o documento.")
    paginas = models.PositiveIntegerField(default=0)
    paginas_sem_texto = models.PositiveIntegerField(
        default=0, help_text="Páginas sem texto extraível (imagem ou digitalização): não aparecem na busca."
    )
    md5 = models.CharField(max_length=32, blank=True)
    importado_em = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["marca", "caminho"], name="documento_unico_por_marca")]
        ordering = ["marca", "titulo"]

    def __str__(self):
        return f"{nome(self.marca)}: {self.titulo}"


class Pagina(models.Model):
    documento = models.ForeignKey(Documento, on_delete=models.CASCADE, related_name="paginas_texto")
    numero = models.PositiveIntegerField(help_text="Página do PDF, a partir de 1.")
    texto = models.TextField()
    busca = SearchVectorField(null=True, editable=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["documento", "numero"], name="pagina_unica_por_documento")]
        indexes = [GinIndex(fields=["busca"], name="pagina_busca_gin")]
        ordering = ["documento", "numero"]

    def __str__(self):
        return f"{self.documento.titulo}, p. {self.numero}"


class PerguntaFesto(models.Model):
    """Uma pergunta ao assistente da Festo, feita pela extensão do Chrome. Sem nome de cliente, pessoa ou projeto."""

    texto = models.TextField()
    sistema = models.CharField(max_length=20, blank=True, help_text="Quem pediu: Vendas ou B&S.")
    situacao = models.CharField(
        max_length=12,
        default="pendente",
        choices=[
            ("pendente", "Na fila"),
            ("entregue", "Com a extensão"),
            ("respondida", "Respondida"),
            ("falha", "Falha"),
        ],
    )
    resposta = models.TextField(blank=True)
    fontes = models.JSONField(default=list, blank=True)
    erro = models.CharField(max_length=300, blank=True)
    pedida_em = models.DateTimeField(auto_now_add=True)
    entregue_em = models.DateTimeField(null=True, blank=True)
    respondida_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["pk"]
        indexes = [models.Index(fields=["situacao", "pedida_em"], name="festo_fila")]

    def __str__(self):
        return self.texto[:80]


class SinalFesto(models.Model):
    """O último sinal da extensão (uma linha só)."""

    visto_em = models.DateTimeField()
    logada = models.BooleanField(default=False)
    versao = models.CharField(max_length=20, blank=True)

    def __str__(self):
        return f"{self.visto_em:%d/%m %H:%M}"
