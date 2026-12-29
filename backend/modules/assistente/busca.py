"""Busca no texto dos documentos: o que o assistente usa para achar a página certa e citá-la.

Busca de texto do Postgres com o dicionário "simple" (os documentos misturam inglês, português e alemão; sem
radicais) e sem acentos dos dois lados. Códigos como "E3Z-LS61" ou "i550" entram como palavras.
"""

from django.db import connection

from .models import Documento, Pagina

LIMITE_MAXIMO = 20
PAGINAS_POR_LEITURA = 5

_BUSCA = """
    SELECT p.id, p.documento_id, p.numero,
           ts_rank_cd(p.busca, q) AS nota,
           ts_headline('simple', unaccent(p.texto), q,  -- sem acento, como a busca
                       'MaxFragments=2, MaxWords=35, MinWords=12, StartSel=«, StopSel=», FragmentDelimiter= … ')
    FROM assistente_pagina p
    JOIN assistente_documento d ON d.id = p.documento_id,
         websearch_to_tsquery('simple', unaccent(%s)) q
    WHERE p.busca @@ q {filtro}
    ORDER BY nota DESC, p.documento_id, p.numero
    LIMIT %s
"""


def buscar(texto, marca=None, limite=10):
    """As páginas que mais combinam com `texto`, com um trecho de cada (o termo encontrado entre « »).

    Primeiro as páginas com todas as palavras; se não houver nenhuma, as que têm alguma delas. Aspas pedem a
    expressão exata e "-palavra" exclui (sintaxe de busca na web do Postgres).
    """
    texto = (texto or "").strip()[:500]
    if not texto:
        return []
    limite = max(1, min(int(limite or 10), LIMITE_MAXIMO))
    filtro, parametros = "", [texto]
    if marca:
        filtro = "AND d.marca = %s"
        parametros.append(marca)
    parametros.append(limite)
    with connection.cursor() as cursor:
        cursor.execute(_BUSCA.format(filtro=filtro), parametros)
        linhas = cursor.fetchall()
        palavras = texto.split()
        if not linhas and len(palavras) > 1 and '"' not in texto:
            # nenhuma página tem todas as palavras: aceita as que têm alguma (as com mais delas vêm antes)
            parametros[0] = " or ".join(palavras)
            cursor.execute(_BUSCA.format(filtro=filtro), parametros)
            linhas = cursor.fetchall()
    documentos = Documento.objects.in_bulk({linha[1] for linha in linhas})
    return [
        {
            "documento_id": doc_id,
            "marca": documentos[doc_id].marca,
            "titulo": documentos[doc_id].titulo,
            "pagina": numero,
            "trecho": trecho,
        }
        for _id, doc_id, numero, _nota, trecho in linhas
    ]


def ler_paginas(documento_id, inicio, fim=None):
    """O texto de algumas páginas seguidas de um documento (no máximo PAGINAS_POR_LEITURA de uma vez)."""
    fim = fim or inicio
    inicio, fim = max(1, int(inicio)), int(fim)
    fim = max(inicio, min(fim, inicio + PAGINAS_POR_LEITURA - 1))
    documento = Documento.objects.filter(pk=documento_id).first()
    if not documento:
        return None
    paginas = Pagina.objects.filter(documento=documento, numero__gte=inicio, numero__lte=fim).values_list(
        "numero", "texto"
    )
    return {
        "documento_id": documento.pk,
        "marca": documento.marca,
        "titulo": documento.titulo,
        "total_de_paginas": documento.paginas,
        "paginas": [{"pagina": numero, "texto": texto} for numero, texto in paginas],
    }


ATUALIZAR_BUSCA = """
    UPDATE assistente_pagina SET busca = to_tsvector('simple', unaccent(texto)) WHERE documento_id = ANY(%s)
"""


def atualizar_busca(documento_ids):
    with connection.cursor() as cursor:
        cursor.execute(ATUALIZAR_BUSCA, [list(documento_ids)])
