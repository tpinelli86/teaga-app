"""Extrai o texto, página por página, dos PDFs de uma marca no Google Drive ("Assistente Tecnico/<Marca>") e grava um
.jsonl.gz para o comando importar_documentos.

Roda fora do servidor (no Mac), com o rclone já autorizado (remoto "gdrive") e o pypdf instalado. Baixa um PDF por
vez para um temporário, lê e apaga. Retoma de onde parou: pula o que o arquivo de saída já tem. Só PDF; o resto
(planilhas, programas, vídeos) é contado no resumo. A saída tem dados dos fabricantes, de uso interno: guardar fora
do repositório (ex.: ~/teaga-dados/assistente/).

    python scripts/extrair_documentos.py omron 1CNa5i50PRXeBmzN08Vh_WgZcsPPZhBsz ~/teaga-dados/assistente/omron.jsonl.gz
    python scripts/extrair_documentos.py lenze 1ZFwjpXa2uHzNCyv5TCttxwbzdg4bLKIv ~/teaga-dados/assistente/lenze.jsonl.gz

O segundo argumento é o id da pasta da marca no Drive (a que tem o _indice.csv).
"""

import argparse
import csv
import gzip
import hashlib
import io
import json
import logging
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from pypdf import PdfReader

RCLONE = shutil.which("rclone") or str(Path.home() / ".local/bin/rclone")
REMOTO = "gdrive"
logging.getLogger("pypdf").setLevel(logging.ERROR)  # PDFs de fabricante trazem muitos avisos de formatação


def rclone(*args, texto=True, tentativas=4):
    """Roda o rclone; o Drive recusa às vezes por excesso de pedidos: tenta de novo com espera crescente."""
    for tentativa in range(tentativas):
        r = subprocess.run([RCLONE, *args], check=False, capture_output=True, text=texto, timeout=3600)
        if r.returncode == 0:
            return r.stdout
        if tentativa < tentativas - 1:
            time.sleep(30 * (tentativa + 1))
    erro = r.stderr if texto else r.stderr.decode(errors="replace")
    linhas = [linha for linha in erro.splitlines() if linha.strip() and "client_id" not in linha]
    raise RuntimeError(" | ".join(linhas)[:300] or "rclone falhou")


def limpar(texto):
    texto = (texto or "").replace("\x00", " ")
    texto = re.sub(r"[ \t\r\f\v]+", " ", texto)
    return re.sub(r"\n\s*\n+", "\n", texto).strip()


def metadados(alvo, marca):
    """Do _indice.csv da marca: o que se sabe de cada arquivo (título, categoria, palavras-chave, link de origem)."""
    try:
        conteudo = rclone("cat", f"{alvo}:_indice.csv")
    except RuntimeError:
        return {}, []
    linhas = list(csv.DictReader(io.StringIO(conteudo)))
    if marca == "omron":
        return {
            linha["arquivo"]: {
                "titulo": re.sub(r"\.pdf$", "", linha.get("nome no Showpad") or linha["arquivo"], flags=re.IGNORECASE),
                "link_origem": linha.get("link original", ""),
            }
            for linha in linhas
            if linha.get("arquivo")
        }, []
    return {}, linhas  # Lenze: o índice é por artigo do portal; casa pelo nome do link (ver casar_lenze)


def _chave(texto):
    return re.sub(r"[^0-9a-z]", "", (texto or "").lower())


def casar_lenze(caminho, artigos):
    """O artigo do portal da Lenze de onde veio o arquivo: o nome da pasta (cópia de pasta) ou do arquivo bate com o
    texto do link no artigo, ou o título do artigo aparece no caminho."""
    partes = [_chave(p) for p in Path(caminho).with_suffix("").parts]
    for artigo in artigos:
        if artigo.get("situação") != "copiado":
            continue
        nome = _chave(artigo.get("arquivo"))
        if nome and nome in partes:
            return artigo
    for artigo in artigos:
        titulo = _chave(artigo.get("artigo"))
        if artigo.get("situação") == "copiado" and len(titulo) > 8 and any(titulo in p for p in partes):
            return artigo
    return None


def ja_extraidos(saida):
    feitos = set()
    if saida.exists():
        try:
            with gzip.open(saida, "rt", encoding="utf-8") as f:
                for linha in f:
                    feitos.add(json.loads(linha)["caminho"])
        except (EOFError, gzip.BadGzipFile, json.JSONDecodeError):
            print("Aviso: o fim do arquivo de saída estava incompleto; o que foi lido fica, o resto é refeito.")
    return feitos


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("marca", choices=["lenze", "omron"])
    p.add_argument("pasta_drive", help="id da pasta da marca no Google Drive")
    p.add_argument("saida", type=Path)
    p.add_argument("--limite", type=int, default=0, help="extrai só os N primeiros PDFs (teste)")
    a = p.parse_args()

    alvo = f"{REMOTO},root_folder_id={a.pasta_drive}"
    por_arquivo, artigos = metadados(alvo, a.marca)
    arquivos = json.loads(rclone("lsjson", "-R", "--files-only", "--hash", f"{alvo}:"))
    pdfs = sorted((f for f in arquivos if f["Path"].lower().endswith(".pdf")), key=lambda f: f["Path"])
    outros = {}
    for f in arquivos:
        if not f["Path"].lower().endswith(".pdf") and f["Path"] != "_indice.csv":
            ext = Path(f["Path"]).suffix.lower() or "(sem extensão)"
            outros[ext] = outros.get(ext, 0) + 1
    a.saida.parent.mkdir(parents=True, exist_ok=True)
    feitos = ja_extraidos(a.saida)
    print(f"{len(pdfs)} PDFs na pasta ({len(feitos)} já extraídos); outros arquivos: {outros}", flush=True)

    conta = {"extraidos": 0, "erros": 0, "paginas": 0, "sem_texto": 0}
    tmp = Path(tempfile.mkdtemp(prefix=f"extrair_{a.marca}_"))
    try:
        for f in pdfs:
            caminho = f["Path"]
            if caminho in feitos:
                continue
            if a.limite and conta["extraidos"] + conta["erros"] >= a.limite:
                break
            local = tmp / "atual.pdf"
            inicio = time.time()
            try:
                rclone("copyto", f"{alvo}:{caminho}", str(local))
                dados = local.read_bytes()
                leitor = PdfReader(io.BytesIO(dados))
                paginas = []
                for pagina in leitor.pages:
                    try:
                        paginas.append(limpar(pagina.extract_text()))
                    except Exception:  # noqa: BLE001 - página corrompida não derruba o documento
                        paginas.append("")
            except Exception as e:  # noqa: BLE001 - registra e segue
                conta["erros"] += 1
                print(f"  ERRO {caminho}: {str(e)[:200]}", file=sys.stderr, flush=True)
                continue
            finally:
                local.unlink(missing_ok=True)

            doc = {"marca": a.marca, "caminho": caminho, "drive_id": f.get("ID", ""), "paginas": paginas}
            doc["md5"] = (f.get("Hashes") or {}).get("md5") or hashlib.md5(dados).hexdigest()
            partes = Path(caminho).parts
            if a.marca == "omron":
                extra = por_arquivo.get(caminho, {})
                doc["titulo"] = extra.get("titulo") or Path(caminho).stem
                doc["link_origem"] = extra.get("link_origem", "")
            else:
                doc["categoria"] = " › ".join(partes[:-1][:2])  # <categoria>/<subcategoria>/... dentro da pasta Lenze
                artigo = casar_lenze(caminho, artigos)
                doc["titulo"] = Path(caminho).stem
                if artigo:
                    if artigo.get("artigo") and _chave(artigo["artigo"]) not in _chave(doc["titulo"]):
                        doc["titulo"] = f"{Path(caminho).stem} ({artigo['artigo']})"
                    doc["palavras_chave"] = artigo.get("palavras-chave", "")
                    doc["link_origem"] = artigo.get("link original", "")
            with gzip.open(a.saida, "at", encoding="utf-8") as saida:
                saida.write(json.dumps(doc, ensure_ascii=False) + "\n")
            vazias = sum(1 for t in paginas if len(t) < 20)
            conta["extraidos"] += 1
            conta["paginas"] += len(paginas)
            conta["sem_texto"] += vazias
            print(
                f"[{conta['extraidos']}] {caminho}: {len(paginas)} p. ({vazias} sem texto), "
                f"{time.time() - inicio:.0f} s",
                flush=True,
            )
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\nResumo: {json.dumps(conta, ensure_ascii=False)}", flush=True)


if __name__ == "__main__":
    main()
