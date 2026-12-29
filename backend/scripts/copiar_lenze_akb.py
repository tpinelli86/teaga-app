"""Copia para o Google Drive os documentos da base de conhecimento da Lenze Brasil para parceiros (Lenze AKB).

A base (lenze_brasil.tomticket.com/kb) é um serviço da Lenze ao distribuidor e pede o login da Autho, que este robô
não tem: o índice dos artigos (título, categoria, palavras-chave e links) é exportado pelo navegador de quem entrou, e
este robô só trabalha com esse arquivo (indice_lenze_akb.json). Decisão do Thomaz (04/12/2026): o Google Drive dele
é o repositório dos documentos técnicos do assistente.

Como copia (rclone, já autorizado na conta Google com `rclone config create gdrive drive scope=drive`):
- arquivo no Google Drive (drive.google.com/file/d/<id>) ou documento Google (docs.google.com/.../d/<id>): cópia
  feita dentro do próprio Google (rclone backend copyid), sem passar pelo Mac;
- pasta no Google Drive (drive.google.com/drive/folders/<id>): cópia da pasta inteira, também dentro do Google;
- SharePoint da Lenze (pede login da Lenze), YouTube e site da Lenze: não copia; fica no índice como pendente/link.

Destino: <pasta do Drive>/Lenze/<categoria>/<subcategoria>/. No fim grava Lenze/_indice.csv no Drive com o que foi
copiado, o que ficou pendente e por quê. Retoma de onde parou: pula o que esse _indice.csv do Drive já marca como
copiado (e, se existir, o que o copiar_lenze_akb.estado.json ao lado do índice marcar); erros são tentados de novo.

    python scripts/copiar_lenze_akb.py ~/Downloads/indice_lenze_akb.json <id da pasta no Drive> [--limite 5] [--simular]
"""

import argparse
import csv
import io
import json
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

RCLONE = shutil.which("rclone") or str(Path.home() / ".local/bin/rclone")
REMOTO = "gdrive"
PAUSA = 0.5  # segundos entre cópias, para não forçar a cota do Google

CATEGORIAS = {
    "catalogues--manuals": "Catálogos e manuais",
    "presentations": "Apresentações",
    "engineering-tools": "Ferramentas de engenharia",
    "events": "Eventos",
    "images--videos": "Imagens e vídeos",
    "product-updates-retrofits": "Atualizações e retrofit",
    "trainings": "Treinamentos",
    "indroduction": "Guia do portal",
}

ARQUIVO = re.compile(r"drive\.google\.com/(?:file/d/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]{20,})")
PASTA = re.compile(r"drive\.google\.com/drive/(?:u/\d+/)?folders/([\w-]{20,})")
DOC = re.compile(r"docs\.google\.com/(?:document|presentation|spreadsheets|file)/d/([\w-]{20,})")


def limpar(nome):
    """Nome seguro para pasta no Drive: sem barras nem espaços nas pontas."""
    nome = re.sub(r"[\\/:*?\"<>|]+", " ", nome or "").strip(" .[]")
    return re.sub(r"\s+", " ", nome)[:120] or "Sem nome"


def classificar(url):
    """('arquivo'|'pasta'|'sharepoint'|'link', id ou None)."""
    if m := ARQUIVO.search(url) or DOC.search(url):
        return "arquivo", m.group(1)
    if m := PASTA.search(url):
        return "pasta", m.group(1)
    if "sharepoint.com" in url:
        return "sharepoint", None
    return "link", None


def rclone(*args, simular=False):
    cmd = [RCLONE, *args]
    if simular:
        print("  [simulado]", " ".join(cmd))
        return True, ""
    r = subprocess.run(cmd, check=False, capture_output=True, text=True, timeout=1800)
    return r.returncode == 0, motivo(r.stderr or r.stdout)


def motivo(saida):
    """Só o que explica o erro: sem o aviso do rclone sobre o acesso ao Google, que sai em toda chamada."""
    if "Error 404" in saida or "notFound" in saida:
        return "arquivo não existe mais no Drive da Lenze (404)"
    linhas = [l for l in saida.splitlines() if l.strip() and "client_id" not in l]
    return " | ".join(linhas).strip()[-300:]


def ja_feito(raiz, estado_arq):
    """Situação anterior de cada link (id do Google ou URL): o _indice.csv do Drive e, por cima, o estado local."""
    feito = {}
    r = subprocess.run(
        [RCLONE, "cat", f"{REMOTO},root_folder_id={raiz}:Lenze/_indice.csv"],
        check=False,
        capture_output=True,
        text=True,
        timeout=300,
    )
    if r.returncode == 0 and r.stdout.strip():
        for linha in csv.DictReader(io.StringIO(r.stdout)):
            url = linha.get("link original") or ""
            _tipo, ident = classificar(url)
            feito[ident or url] = linha.get("situação") or ""
        print(f"Índice do Drive: {sum(v == 'copiado' for v in feito.values())} links já copiados serão pulados.")
    else:
        print("Índice do Drive não encontrado: começa do zero.")
    if estado_arq.exists():
        feito.update(json.loads(estado_arq.read_text()))
    return feito


def destino(raiz, artigo):
    sub = artigo.get("sub") or []
    partes = ["Lenze", CATEGORIAS.get(artigo["cat"], limpar(artigo["cat"]))]
    if sub:
        partes.append(limpar(sub[0]))
    return f"{REMOTO},root_folder_id={raiz}:" + "/".join(partes)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("indice", type=Path)
    p.add_argument("pasta_drive", help="id da pasta de destino no Google Drive")
    p.add_argument("--limite", type=int, default=0, help="copia só os N primeiros links (teste)")
    p.add_argument("--simular", action="store_true", help="mostra o que faria, sem copiar")
    a = p.parse_args()

    artigos = json.loads(a.indice.read_text(encoding="utf-8"))
    for art in artigos:  # o h1 da página é o nome do portal; o título do artigo é o texto do link ou o slug
        if not art.get("titulo") or art["titulo"].startswith("Base de Conhecimento"):
            primeiro = next((l["t"] for l in art.get("links", []) if l.get("t")), "")
            art["titulo"] = primeiro or art.get("slug", "").replace("-", " ")
    estado_arq = a.indice.with_name("copiar_lenze_akb.estado.json")
    estado = ja_feito(a.pasta_drive, estado_arq)

    linhas, feitos = [], 0
    for art in artigos:
        dest = destino(a.pasta_drive, art)
        for link in art.get("links", []):
            url = link["u"]
            tipo, ident = classificar(url)
            chave = ident or url
            situacao = estado.get(chave)
            if tipo in ("arquivo", "pasta") and situacao != "copiado":
                if a.limite and feitos >= a.limite:
                    situacao = situacao or "não tentado"
                else:
                    print(f"{art['titulo'][:70]} → {dest.split(':', 1)[1]}")
                    if tipo == "arquivo":
                        ok, msg = rclone("backend", "copyid", f"{REMOTO}:", ident, dest + "/", simular=a.simular)
                    else:
                        alvo = f"{dest}/{limpar(link.get('t') or art['titulo'])}"
                        ok, msg = rclone(
                            "copy",
                            f"{REMOTO},root_folder_id={ident}:",
                            alvo,
                            "--drive-server-side-across-configs",
                            simular=a.simular,
                        )
                    situacao = "copiado" if ok else f"erro: {msg}"
                    if not ok:
                        print("  ", situacao, file=sys.stderr)
                    if not a.simular:
                        estado[chave] = situacao
                        estado_arq.write_text(json.dumps(estado, ensure_ascii=False, indent=1))
                    feitos += 1
                    time.sleep(PAUSA)
            elif tipo == "sharepoint":
                situacao = "pendente: SharePoint da Lenze pede login da Lenze"
            elif tipo == "link":
                situacao = "só link (vídeo ou site)"
            linhas.append(
                [
                    CATEGORIAS.get(art["cat"], art["cat"]),
                    "; ".join(art.get("sub") or []),
                    art["titulo"],
                    link.get("t", ""),
                    url,
                    tipo,
                    situacao,
                    art.get("kw", ""),
                ]
            )

    saida = io.StringIO()
    w = csv.writer(saida)
    w.writerow(
        ["categoria", "subcategoria", "artigo", "arquivo", "link original", "tipo", "situação", "palavras-chave"]
    )
    w.writerows(linhas)
    csv_local = a.indice.with_name("_indice_lenze_akb.csv")
    csv_local.write_text(saida.getvalue(), encoding="utf-8")
    if not a.simular:
        rclone("copyto", str(csv_local), f"{REMOTO},root_folder_id={a.pasta_drive}:Lenze/_indice.csv")

    conta = {}
    for linha in linhas:
        chave = linha[6].split(":")[0]
        conta[chave] = conta.get(chave, 0) + 1
    print("\nResumo:", json.dumps(conta, ensure_ascii=False))


if __name__ == "__main__":
    main()
