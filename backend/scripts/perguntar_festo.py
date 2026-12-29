"""Prova de conceito: faz uma pergunta ao Assistente Virtual da Festo (virtual-assistant.festo.com) por um navegador
sem tela e devolve a resposta e as fontes que ele citou.

Por quê assim: a Festo autorizou a Autho (distribuidor oficial) a usar o assistente, mas ele foi feito por um
fornecedor da Festo e não tem API (17/12/2026). Então o robô usa a página como uma pessoa usaria.
O assistente pede uma conta Festo. O robô nunca digita senha: uma pessoa entra uma vez, no navegador aberto por
`--entrar`, e a sessão fica guardada fora do repositório (FESTO_SESSAO, padrão ~/.config/teaga/festo_sessao.json,
só leitura do dono). Sem sessão válida o robô para e avisa.
Regras: uma pergunta por pedido de alguém (nada de varrer o assistente), pausa entre perguntas, recusa os cookies não
essenciais; se a página pedir verificação anti-robô (captcha) ou bloquear, o robô para e avisa, sem tentar contornar.

    python scripts/perguntar_festo.py --entrar            # abre o navegador para a pessoa entrar na conta Festo
    python scripts/perguntar_festo.py "pergunta" ["pergunta de continuação" ...] [--json] [--ver]

Precisa do Playwright (pip install playwright) e de um Chrome/Chromium; usa o Google Chrome instalado ou o caminho
em FESTO_CHROME.
"""

import argparse
import json
import os
import re
import sys
import time

from playwright.sync_api import TimeoutError as PWTimeout
from playwright.sync_api import sync_playwright

URL = "https://virtual-assistant.festo.com/"
LIMITE_RESPOSTA = 180  # segundos
SESSAO = os.path.expanduser(os.environ.get("FESTO_SESSAO", "~/.config/teaga/festo_sessao.json"))
PAUSA = 3  # segundos entre perguntas da mesma conversa
BLOQUEIO = re.compile(r"captcha|are you a robot|verify you are human|access denied|acesso negado", re.IGNORECASE)


class Bloqueado(RuntimeError):
    pass


def recusar_cookies(page):
    """Escolhe a opção mais restritiva do aviso de cookies, se ele aparecer."""
    for nome in ("Recusar", "Rejeitar", "Recusar todos", "Continuar sem aceitar", "Decline", "Reject all"):
        botao = page.get_by_role("button", name=re.compile(f"^{nome}", re.IGNORECASE))
        if botao.count():
            botao.first.click()
            return


def fechar_tour(page):
    botao = page.get_by_role("button", name=re.compile("Pular o tour|Skip", re.IGNORECASE))
    if botao.count():
        botao.first.click()


def checar_bloqueio(page):
    if BLOQUEIO.search(page.content()[:20000]):
        raise Bloqueado("A página da Festo pediu verificação anti-robô ou bloqueou o acesso. Parei sem contornar.")


def perguntar(page, texto):
    antes = page.locator('[data-testid="assistant-message"]').count()
    caixa = page.locator('[data-testid="message-input"]')
    if not caixa.count():
        caixa = page.get_by_placeholder(re.compile("Descreva seu problema|Digite sua mensagem", re.IGNORECASE))
    caixa.first.fill(texto)
    caixa.first.press("Enter")

    # A resposta terminou quando aparecem os botões de avaliação da nova mensagem.
    fim = time.time() + LIMITE_RESPOSTA
    while time.time() < fim:
        msgs = page.locator('[data-testid="assistant-message"]')
        if msgs.count() > antes:
            ultima = msgs.nth(msgs.count() - 1)
            if ultima.locator('[data-testid="feedback-button-thumbs-up"]').count():
                return ler_resposta(ultima)
        checar_bloqueio(page)
        time.sleep(1)
    raise TimeoutError(f"A Festo não respondeu em {LIMITE_RESPOSTA} s.")


def ler_resposta(msg):
    # Tira do texto os botões de citação (nome da fonte + número), que a página intercala nos trechos.
    texto = msg.locator('[data-testid="markdown-message"]').evaluate_all(
        """els => els.map(e => { const c = e.cloneNode(true);
               c.querySelectorAll('button, [data-testid^="markdown-source"]').forEach(b => b.remove());
               return c.innerText; })"""
    )
    fontes = []
    cards = msg.locator('[data-testid^="search-tool-result-card-"]')
    for i in range(cards.count()):
        partes = [p.strip() for p in cards.nth(i).inner_text().split("\n") if p.strip()]
        # formato: número, tipo (Dados técnicos, Documento, Instruções), título
        fontes.append(
            {
                "n": partes[0] if partes else str(i + 1),
                "tipo": partes[1] if len(partes) > 2 else "",
                "titulo": partes[-1] if partes else "",
            }
        )
    resposta = re.sub(r"\n{3,}", "\n\n", "\n\n".join(texto))
    return {"resposta": resposta.strip(), "fontes": fontes}


def navegador(pw, headless):
    opcoes = {"headless": headless}
    if os.environ.get("FESTO_CHROME"):
        opcoes["executable_path"] = os.environ["FESTO_CHROME"]
    else:
        opcoes["channel"] = "chrome"
    return pw.chromium.launch(**opcoes)


def logado(ctx):
    """Entrou quando alguma aba está no assistente com a caixa de pergunta (sem login, a página manda para o login)."""
    for pg in ctx.pages:
        try:
            if not pg.url.startswith(URL) or "/login" in pg.url:
                continue
            if not pg.locator('textarea, [data-testid="message-input"]').count():
                continue
            return True
        except Exception:  # noqa: BLE001, S112 - a página pode estar trocando de endereço
            continue
    return False


def entrar():
    """Abre o assistente num navegador visível; a pessoa entra na conta Festo; a sessão é guardada em SESSAO.

    O perfil do navegador fica ao lado da sessão (festo_perfil/), para o login sobreviver se for preciso repetir.
    """
    perfil = os.path.join(os.path.dirname(SESSAO), "festo_perfil")
    os.makedirs(perfil, mode=0o700, exist_ok=True)
    with sync_playwright() as pw:
        opcoes = {"headless": False, "locale": "pt-BR"}
        if os.environ.get("FESTO_CHROME"):
            opcoes["executable_path"] = os.environ["FESTO_CHROME"]
        else:
            opcoes["channel"] = "chrome"
        ctx = pw.chromium.launch_persistent_context(perfil, **opcoes)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(URL)
        time.sleep(5)  # a página do assistente só manda para o login depois de carregar
        print("Entre na conta Festo na janela que abriu. Espero até 10 minutos.", flush=True)
        fim, ultimo = time.time() + 600, ""
        while time.time() < fim:
            urls = [pg.url for pg in ctx.pages]
            if urls != ultimo:
                print("  páginas:", [u.split("?")[0] for u in urls], flush=True)
                ultimo = urls
            if logado(ctx):
                time.sleep(4)
                if logado(ctx):  # confirma que não foi só um instante antes de mandar para o login
                    break
            time.sleep(2)
        else:
            ctx.close()
            sys.exit("Não deu tempo de entrar. Nada foi guardado.")
        ctx.storage_state(path=SESSAO)
        os.chmod(SESSAO, 0o600)
        ctx.close()
    print(f"Sessão guardada em {SESSAO}.", flush=True)
    return 0


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("perguntas", nargs="*")
    p.add_argument("--entrar", action="store_true", help="abre o navegador para uma pessoa entrar na conta Festo")
    p.add_argument("--json", action="store_true", help="saída em JSON")
    p.add_argument("--ver", action="store_true", help="mostra o navegador (para acompanhar)")
    a = p.parse_args()
    if a.entrar:
        return entrar()
    if not a.perguntas:
        p.error("faltou a pergunta")
    perfil = os.path.join(os.path.dirname(SESSAO), "festo_perfil")
    if not os.path.isdir(perfil):
        sys.exit(f"Sem perfil da Festo em {perfil}. Rode com --entrar e peça a quem tem a conta para entrar.")

    resultados = []
    with sync_playwright() as pw:
        # O perfil guardado pelo --entrar mantém o login e deixa o navegador renová-lo sozinho.
        opcoes = {"headless": not a.ver, "locale": "pt-BR", "viewport": {"width": 1280, "height": 900}}
        if os.environ.get("FESTO_CHROME"):
            opcoes["executable_path"] = os.environ["FESTO_CHROME"]
        else:
            opcoes["channel"] = "chrome"
        ctx = pw.chromium.launch_persistent_context(perfil, **opcoes)
        page = ctx.new_page()
        try:
            page.goto(URL, wait_until="networkidle", timeout=60000)
            page.wait_for_timeout(3000)
            checar_bloqueio(page)
            if "auth.festo.com" in page.url or not logado(ctx):
                raise Bloqueado("A sessão da Festo expirou. Rode com --entrar para alguém entrar de novo.")
            recusar_cookies(page)
            fechar_tour(page)
            for i, pergunta in enumerate(a.perguntas):
                if i:
                    time.sleep(PAUSA)
                inicio = time.time()
                r = perguntar(page, pergunta)
                r.update(pergunta=pergunta, segundos=round(time.time() - inicio), conversa=page.url)
                resultados.append(r)
        except (Bloqueado, TimeoutError, PWTimeout) as e:
            resultados.append({"erro": str(e)})
        finally:
            ctx.close()

    if a.json:
        print(json.dumps(resultados, ensure_ascii=False, indent=1))
    else:
        for r in resultados:
            if "erro" in r:
                print("ERRO:", r["erro"], file=sys.stderr)
                continue
            print(f"\n> {r['pergunta']}  ({r['segundos']} s)\n\n{r['resposta']}\n\nFontes:")
            for f in r["fontes"]:
                print(f"  {f['n']}. [{f['tipo']}] {f['titulo']}")
    return 1 if any("erro" in r for r in resultados) else 0


if __name__ == "__main__":
    sys.exit(main())
