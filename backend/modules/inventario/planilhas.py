"""Leitura das planilhas do inventário e a planilha do resultado."""

import re
import unicodedata
from decimal import Decimal, InvalidOperation
from io import BytesIO

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill

# Erros de digitação da planilha de novembro/2026, cada um com um local certo que já existe nela. O nome original
# fica em `Item.localizacao_original`. Os duvidosos (EST-OMRON-03, PRAT-FESTO-F) ficam como estão.
LOCAIS_CORRIGIDOS = {
    "EEST-FESTO-I-02": "EST-FESTO-I-02",
    "EST-FESTO-I-O2": "EST-FESTO-I-02",
    "EST-FEST-B-04": "EST-FESTO-B-04",
    "EST-OMROM-E-03": "EST-OMRON-E-03",
    "EST-OMROM-G-01": "EST-OMRON-G-01",
    "EST-OMRON-E-O2": "EST-OMRON-E-02",
    "PRAT-OMERON-12": "PRAT-OMRON-12",
    "PART-OMRON-01": "PRAT-OMRON-01",
}
TIPOS = {"EST": "Estante", "PRAT": "Prateleira"}
OUTROS = "Outros locais"


class PlanilhaInvalida(ValueError):
    pass


def texto(valor):
    """Código numérico do Excel (130801 ou 130801.0) vira texto sem casas."""
    if valor is None:
        return ""
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    return re.sub(r"\s+", " ", str(valor)).strip()


def sem_acento(valor):
    return "".join(c for c in unicodedata.normalize("NFD", texto(valor)) if not unicodedata.combining(c)).upper()


def chave_do_codigo(codigo):
    """O código sem hífen, ponto ou espaço, em maiúsculas: quem conta digita como quiser."""
    return re.sub(r"[^0-9A-Z]", "", sem_acento(codigo))


def chave_do_item(codigo, descricao):
    return chave_do_codigo(codigo) or f"DESC {sem_acento(descricao)}"


def area_e_posicao(nome):
    m = re.fullmatch(r"(EST|PRAT)-([A-Z]+)-(.+)", nome)
    if not m:
        return OUTROS, nome
    return f"{TIPOS[m[1]]} {m[2].capitalize()}", m[3]


def _abrir(arquivo):
    try:
        return load_workbook(arquivo, read_only=True, data_only=True)
    except Exception as e:  # o openpyxl levanta tipos variados para arquivo estragado
        raise PlanilhaInvalida("Não consegui abrir o arquivo. Envie a planilha em .xlsx.") from e


def _cabecalho(aba, obrigatorias):
    """(número da linha, {coluna: posição}) do cabeçalho nas 10 primeiras linhas, ou None."""
    for n, linha in enumerate(aba.iter_rows(max_row=10, max_col=20, values_only=True), start=1):
        colunas = {}
        for i, valor in enumerate(linha):
            colunas.setdefault(sem_acento(valor), i)
        if all(c in colunas for c in obrigatorias):
            return n, colunas
    return None


def _procurar(livro, obrigatorias, preferida=None):
    abas = sorted(livro.worksheets, key=lambda a: sem_acento(a.title) != preferida)
    for aba in abas:
        achado = _cabecalho(aba, obrigatorias)
        if achado:
            return aba, *achado
    return None


def ler_lista(arquivo):
    """Os itens da aba INVENTÁRIO, na ordem dela. Só código, descrição, fornecedor e localização: a quantidade e o
    saldo que estão na planilha nem são lidos (decisão de 29/12/2026: contar do zero)."""
    livro = _abrir(arquivo)
    achado = _procurar(livro, ["CODIGO", "DESCRITIVO", "LOCALIZACAO"], "INVENTARIO")
    if not achado:
        raise PlanilhaInvalida("Não achei as colunas CÓDIGO, DESCRITIVO e LOCALIZAÇÃO em nenhuma aba.")
    aba, inicio, col = achado
    itens, vistos, problemas = [], {}, []
    for n, linha in enumerate(aba.iter_rows(min_row=inicio + 1, max_col=20, values_only=True), start=inicio + 1):
        codigo, descricao = texto(linha[col["CODIGO"]]), texto(linha[col["DESCRITIVO"]])
        original = texto(linha[col["LOCALIZACAO"]]).upper()
        if not codigo and not descricao:
            continue
        if not original:
            problemas.append(f"linha {n}: {codigo or descricao} sem localização")
            continue
        local, chave = LOCAIS_CORRIGIDOS.get(original, original), chave_do_item(codigo, descricao)
        if (local, chave) in vistos:
            problemas.append(f"linha {n}: {codigo or descricao} repete a linha {vistos[local, chave]} em {local}")
            continue
        vistos[local, chave] = n
        fornecedor = texto(linha[col["FORNECEDOR"]]) if "FORNECEDOR" in col else ""
        itens.append(
            {
                "codigo": codigo[:60],
                "chave": chave[:320],
                "descricao": descricao[:300],
                "fornecedor": fornecedor[:80],
                "local": local[:80],
                "original": original[:80],
                "ordem": n,
            }
        )
    livro.close()
    if problemas:
        raise PlanilhaInvalida("Corrija a planilha e envie de novo: " + "; ".join(problemas[:10]))
    if not itens:
        raise PlanilhaInvalida("A planilha não tem itens.")
    return itens


def ler_saldo(arquivo):
    """({código: (descrição, saldo)}, período) do relatório de posição de estoque do Omie, somando os locais."""
    livro = _abrir(arquivo)
    achado = _procurar(livro, ["LOCAL DE ESTOQUE (CODIGO)", "CODIGO DO PRODUTO", "QUANTIDADE"], "OMIE")
    if not achado:
        raise PlanilhaInvalida(
            "Não achei as colunas Local de Estoque (Código), Código do Produto e Quantidade em nenhuma aba."
        )
    aba, inicio, col = achado
    saldos, periodos = {}, set()
    for n, linha in enumerate(aba.iter_rows(min_row=inicio + 1, max_col=20, values_only=True), start=inicio + 1):
        codigo = texto(linha[col["CODIGO DO PRODUTO"]]).upper()[:60]
        if not codigo:
            continue
        valor = linha[col["QUANTIDADE"]]
        try:
            quantidade = Decimal(str(valor if valor not in (None, "") else 0))
        except InvalidOperation as e:
            raise PlanilhaInvalida(f"Quantidade que não é número na linha {n}: {valor}") from e
        descricao = texto(linha[col["DESCRICAO DO PRODUTO"]]) if "DESCRICAO DO PRODUTO" in col else ""
        antes = saldos.get(codigo)
        saldos[codigo] = (descricao[:300], quantidade + (antes[1] if antes else 0))
        if "PERIODO" in col and linha[col["PERIODO"]]:
            periodos.add(texto(linha[col["PERIODO"]]))
    livro.close()
    if not saldos:
        raise PlanilhaInvalida("O relatório do Omie não tem produtos.")
    if len(periodos) > 1:
        raise PlanilhaInvalida("O relatório tem mais de um período. Exporte só o período da contagem.")
    return saldos, next(iter(periodos), "")


def _aba(livro, titulo, colunas, linhas):
    aba = livro.create_sheet(titulo)
    aba.append([c for c, _ in colunas])
    for celula in aba[1]:
        celula.font, celula.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="061644")
    for linha in linhas:
        aba.append(linha)
        for celula in aba[aba.max_row]:
            if celula.data_type == "f":  # texto digitado que começa com "=" não pode virar fórmula no Excel
                celula.data_type = "s"
    for i, (_, largura) in enumerate(colunas):
        aba.column_dimensions[aba.cell(1, i + 1).column_letter].width = largura
    aba.freeze_panes = "A2"
    aba.auto_filter.ref = aba.dimensions


def exportar(resultado):
    livro = Workbook()
    livro.remove(livro.active)
    _aba(
        livro,
        "Ajustes no Omie",
        [("Código no Omie", 24), ("Descrição", 60), ("Contado", 12), ("Saldo Omie", 12), ("Ajuste", 12), ("Locais", 40)],
        [
            [p["codigo_omie"] or p["codigo"], p["descricao"], p["contado"], p["saldo"], p["desvio"], ", ".join(p["locais"])]
            for p in resultado["produtos"]
            if p["desvio"] and not p["sem_omie"]
        ],
    )  # fmt: skip
    _aba(
        livro,
        "Contagens",
        [("Localização", 24), ("Código", 24), ("Descrição", 60), ("Fornecedor", 20), ("Fora da lista", 12),
         ("1ª contagem", 12), ("2ª contagem", 12), ("Conferência", 12), ("Final", 12), ("Situação", 24)],
        [
            [i["local"], i["codigo"], i["descricao"], i["fornecedor"], "sim" if i["fora_da_lista"] else "",
             *i["contagens"], i["final"], i["situacao_nome"]]
            for i in resultado["itens"]
        ],
    )  # fmt: skip
    _aba(
        livro,
        "Saldo fora da contagem",
        [("Código no Omie", 24), ("Descrição", 60), ("Saldo Omie", 12)],
        [[s["codigo"], s["descricao"], s["saldo"]] for s in resultado["nao_contados"]],
    )
    _aba(
        livro,
        "Sem cadastro no Omie",
        [("Código", 24), ("Descrição", 60), ("Contado", 12), ("Locais", 40)],
        [
            [p["codigo"], p["descricao"], p["contado"], ", ".join(p["locais"])]
            for p in resultado["produtos"]
            if p["sem_omie"]
        ],
    )
    saida = BytesIO()
    livro.save(saida)
    return saida.getvalue()
