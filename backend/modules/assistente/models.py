"""Assistente técnico: o texto dos documentos dos fabricantes, página por página, para buscar e citar.

Origem (decisões do Thomaz, dez/2026): o repositório é o Google Drive dele, pasta "Assistente Tecnico".
- Lenze: base de conhecimento da Lenze Brasil para parceiros (copiada pelo scripts/copiar_lenze_akb.py);
- Omron: o compartilhamento que a Omron fez para a B&S no Showpad (scripts/copiar_omron_showpad.py);
- Festo: não guarda documentos; a Festo responde pelo assistente dela (scripts/perguntar_festo.py).

O texto é extraído fora do servidor (scripts/extrair_documentos.py) e entra pelo comando importar_documentos. Só
quem entrou com a conta da empresa consulta (nada disto vai para o portfólio aberto). Nenhum preço, custo ou cliente.
"""

from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.search import SearchVectorField
from django.db import models


class Marca(models.TextChoices):
    LENZE = "lenze", "Lenze"
    OMRON = "omron", "Omron"
    FESTO = "festo", "Festo"


class Documento(models.Model):
    marca = models.CharField(max_length=20, choices=Marca.choices)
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
        return f"{self.get_marca_display()}: {self.titulo}"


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
