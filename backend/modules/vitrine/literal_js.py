"""Lê um literal de dados em JavaScript (objetos, listas, textos, números, true/false/null) sem executar código.

O site da B&S guarda o portfólio em variáveis do próprio script (`var CATS=[...]`, `var VD={...}`). Em vez de rodar
o JavaScript do site, este leitor percorre o texto e só aceita dados: chaves sem aspas, textos com aspas simples ou
duplas, vírgula sobrando no fim. Um nome solto (outra variável) só é aceito se vier em `constantes`; qualquer outra
coisa (função, conta, chamada) é erro, salvo a junção de textos com + (`IM+'foto.jpg'`), e a importação para com a mensagem do ponto exato.
"""

import json
import re

_NOME = re.compile(r"[A-Za-z_$][\w$]*")
_NUMERO = re.compile(r"-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?")
_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0", "/": "/"}


class LiteralInvalido(ValueError):
    pass


class _Leitor:
    def __init__(self, texto, inicio, constantes):
        self.s, self.i, self.constantes = texto, inicio, constantes or {}

    def erro(self, motivo):
        trecho = self.s[max(0, self.i - 40) : self.i + 40].replace("\n", " ")
        raise LiteralInvalido(f"{motivo} na posição {self.i}: …{trecho}…")

    def espacos(self):
        s = self.s
        while self.i < len(s):
            c = s[self.i]
            if c.isspace():
                self.i += 1
            elif s.startswith("//", self.i):
                fim = s.find("\n", self.i)
                self.i = len(s) if fim < 0 else fim + 1
            elif s.startswith("/*", self.i):
                fim = s.find("*/", self.i + 2)
                if fim < 0:
                    self.erro("comentário sem fim")
                self.i = fim + 2
            else:
                break

    def valor(self):
        """Um valor; aceita também a junção de textos com + (`IM + 'foto.jpg'`), comum nos endereços de imagem."""
        resultado = self.primario()
        while True:
            self.espacos()
            if self.i < len(self.s) and self.s[self.i] == "+":
                self.i += 1
                direita = self.primario()
                if not (isinstance(resultado, str) and isinstance(direita, str)):
                    self.erro("soma que não é de textos")
                resultado += direita
            else:
                return resultado

    def primario(self):
        self.espacos()
        if self.i >= len(self.s):
            self.erro("fim inesperado")
        c = self.s[self.i]
        if c == "[":
            return self.lista()
        if c == "{":
            return self.objeto()
        if c in "'\"`":
            return self.texto()
        m = _NUMERO.match(self.s, self.i)
        if m:
            self.i = m.end()
            n = m.group()
            return float(n) if any(x in n for x in ".eE") else int(n)
        m = _NOME.match(self.s, self.i)
        if m:
            nome = m.group()
            self.i = m.end()
            if nome in ("true", "false", "null"):
                return {"true": True, "false": False, "null": None}[nome]
            if nome in self.constantes:
                return self.constantes[nome]
            self.i = m.start()
            self.erro(f"nome desconhecido {nome!r}")
        self.erro(f"caractere inesperado {c!r}")

    def texto(self):
        aspas = self.s[self.i]
        self.i += 1
        partes = []
        while True:
            if self.i >= len(self.s):
                self.erro("texto sem fim")
            c = self.s[self.i]
            if c == aspas:
                self.i += 1
                return "".join(partes)
            if aspas == "`" and self.s.startswith("${", self.i):
                self.erro("texto com expressão")
            if c == "\\":
                prox = self.s[self.i + 1]
                if prox == "u":
                    partes.append(chr(int(self.s[self.i + 2 : self.i + 6], 16)))
                    self.i += 6
                    continue
                if prox == "\n":
                    self.i += 2
                    continue
                partes.append(_ESCAPES.get(prox, prox))
                self.i += 2
                continue
            partes.append(c)
            self.i += 1

    def lista(self):
        self.i += 1
        itens = []
        while True:
            self.espacos()
            if self.s[self.i] == "]":
                self.i += 1
                return itens
            itens.append(self.valor())
            self.espacos()
            if self.s[self.i] == ",":
                self.i += 1
            elif self.s[self.i] != "]":
                self.erro("esperava , ou ]")

    def objeto(self):
        self.i += 1
        obj = {}
        while True:
            self.espacos()
            if self.s[self.i] == "}":
                self.i += 1
                return obj
            if self.s[self.i] in "'\"":
                chave = self.texto()
            else:
                m = _NOME.match(self.s, self.i) or _NUMERO.match(self.s, self.i)
                if not m:
                    self.erro("chave inválida")
                chave = m.group()
                self.i = m.end()
            self.espacos()
            if self.s[self.i] != ":":
                self.erro("esperava :")
            self.i += 1
            obj[chave] = self.valor()
            self.espacos()
            if self.s[self.i] == ",":
                self.i += 1
            elif self.s[self.i] != "}":
                self.erro("esperava , ou }")


def ler_literal(texto, inicio=0, constantes=None):
    """Lê o literal que começa em `inicio` (um `[` ou `{`). Devolve (valor, posição logo depois do literal)."""
    leitor = _Leitor(texto, inicio, constantes)
    valor = leitor.valor()
    return valor, leitor.i


def ler_variavel(texto, nome, constantes=None):
    """Acha `var|let|const <nome> = <literal>` no script e lê o literal."""
    m = re.search(rf"(?:var|let|const)\s+{re.escape(nome)}\s*=\s*", texto)
    if not m:
        raise LiteralInvalido(f"variável {nome} não encontrada")
    return ler_literal(texto, m.end(), constantes)[0]


def textos_do_script(texto):
    """Variáveis de texto simples do script (`var IM='img/'`), para resolver junções como `IM+'foto.jpg'`."""
    return {
        m.group(1): m.group(3)
        for m in re.finditer(r"(?:var|let|const)\s+(\w+)\s*=\s*(['\"])([^'\"\\\n]*)\2\s*[;,]", texto)
    }


def como_json(valor):
    return json.dumps(valor, ensure_ascii=False)
