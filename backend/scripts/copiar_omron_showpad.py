"""Copia para o Google Drive os documentos que a Omron compartilhou com a B&S pelo Showpad.

O compartilhamento (omron-oaa.showpad.com/share/<código>) foi feito por um representante da Omron para a B&S, sem
login, e libera o download de todos os arquivos ("allowDownloadAll"). Este robô baixa só o que a própria página
marca como liberado para download; o que vier marcado como não liberado fica no índice, sem cópia. Decisão do
Thomaz (17/12/2026): destino é a pasta "Assistente Tecnico › Omron" no Google Drive dele.

Como copia: lê a lista de arquivos do compartilhamento, baixa cada PDF para um temporário, confere que é PDF, envia ao
Drive com o rclone (já autorizado) e apaga o temporário. Arquivos repetidos no compartilhamento (mesmo documento
mais de uma vez, ou o mesmo PDF com outro nome) são copiados uma vez só: o índice registra de qual é cópia. No fim grava _indice.csv na pasta do Drive. Retoma de onde parou: pula o
que o _indice.csv do Drive já marca como copiado.

    python scripts/copiar_omron_showpad.py <código do compartilhamento> <id da pasta no Drive> [--limite 5] [--simular]
"""

import argparse
import csv
import hashlib
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

RCLONE = shutil.which("rclone") or str(Path.home() / ".local/bin/rclone")
REMOTO = "gdrive"
BASE = "https://omron-oaa.showpad.com"
AGENTE = "Mozilla/5.0 (compatible; TeagaAssistenteTecnico/1.0)"
PAUSA = 1.0  # segundos entre downloads, para não forçar o servidor da Omron
COLUNAS = ["arquivo", "nome no Showpad", "páginas", "tamanho (MB)", "link original", "situação", "md5"]


def curl(url, *args, timeout=600):
    """Baixa com o curl do sistema (usa os certificados do macOS; o Python do python.org não traz os seus)."""
    r = subprocess.run(
        ["curl", "-sSfL", "--max-time", str(timeout), "-A", AGENTE, *args, url],
        check=False,
        capture_output=True,
        timeout=timeout + 30,
    )
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode(errors="replace").strip() or f"curl saiu com {r.returncode}")
    return r.stdout


def baixar_json(url):
    return json.loads(curl(url, "-H", "Accept: application/json", timeout=60))


def baixar_arquivo(url, destino):
    curl(url, "-o", str(destino))
    with open(destino, "rb") as f:
        if f.read(5) != b"%PDF-":
            raise ValueError("o servidor não devolveu um PDF")


def limpar(nome):
    nome = re.sub(r"[\\/:*?\"<>|]+", " ", nome or "").strip(" .")
    return re.sub(r"\s+", " ", nome)[:150] or "Sem nome.pdf"


def rclone(*args):
    r = subprocess.run([RCLONE, *args], check=False, capture_output=True, text=True, timeout=1800)
    saida = [l for l in (r.stderr or r.stdout).splitlines() if l.strip() and "client_id" not in l]
    return r.returncode == 0, " | ".join(saida)[-300:]


def ja_copiados(alvo):
    r = subprocess.run([RCLONE, "cat", f"{alvo}:_indice.csv"], check=False, capture_output=True, text=True, timeout=300)
    if r.returncode != 0 or not r.stdout.strip():
        return {}
    return {
        l["link original"]: l
        for l in csv.DictReader(io.StringIO(r.stdout))
        if l.get("situação") == "copiado" or l.get("situação", "").startswith("repetido")
    }


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("codigo", help="código do compartilhamento (o fim do link /share/<código>)")
    p.add_argument("pasta_drive", help="id da pasta de destino no Google Drive")
    p.add_argument("--limite", type=int, default=0, help="copia só os N primeiros arquivos (teste)")
    p.add_argument("--simular", action="store_true", help="mostra o que faria, sem baixar nem copiar")
    a = p.parse_args()

    alvo = f"{REMOTO},root_folder_id={a.pasta_drive}"
    dados = baixar_json(f"{BASE}/showcase/share/{a.codigo}/items/with-svg")
    if not dados.get("success"):
        sys.exit("O Showpad não devolveu a lista (o compartilhamento pode ter sido revogado).")
    itens = dados["data"]["items"]
    feitos = ja_copiados(alvo)
    print(f"{len(itens)} itens no compartilhamento; {len(feitos)} já feitos serão pulados.")

    linhas, vistos, nomes, tentados = [], set(), set(), 0
    md5s = {}
    for l in feitos.values():
        if l["arquivo"]:
            nomes.add(l["arquivo"])
            md5s[l.get("md5", "")] = l["arquivo"]
    tmp = Path(tempfile.mkdtemp(prefix="omron_"))
    try:
        for item in itens:
            asset = item.get("asset") or {}
            nome_sp = asset.get("displayName", "")
            url = asset.get("downloadUrl") or ""
            pres = (asset.get("presentations") or [{}])[0]
            paginas = pres.get("numberOfPages", "")
            if asset.get("id") in vistos:
                continue  # o mesmo documento aparece mais de uma vez no compartilhamento
            vistos.add(asset.get("id"))
            if not item.get("isDownloadable") or not url:
                linhas.append(["", nome_sp, paginas, "", f"{BASE}/share/{a.codigo}", "não liberado para download", ""])
                continue
            if url in feitos:
                linhas.append([feitos[url].get(c, "") for c in COLUNAS])
                continue
            if a.limite and tentados >= a.limite:
                linhas.append(["", nome_sp, paginas, "", url, "não tentado", ""])
                continue
            nome = limpar(nome_sp)
            if nome in nomes:  # nomes iguais para documentos diferentes: acrescenta o começo do id
                base, ext = (nome.rsplit(".", 1) + ["pdf"])[:2]
                nome = f"{base} [{asset['id'][:6]}].{ext}"
            nomes.add(nome)
            tentados += 1
            print(f"[{tentados}] {nome}")
            if a.simular:
                linhas.append([nome, nome_sp, paginas, "", url, "simulado", ""])
                continue
            local = tmp / "atual.pdf"
            md5 = ""
            try:
                baixar_arquivo(url, local)
                mb = round(local.stat().st_size / 1e6, 1)
                md5 = hashlib.md5(local.read_bytes()).hexdigest()
                if md5 in md5s:
                    situacao = f"repetido: mesmo PDF que {md5s[md5]}"
                    nomes.discard(nome)
                    nome = ""
                else:
                    ok, msg = rclone("copyto", str(local), f"{alvo}:{nome}")
                    situacao = "copiado" if ok else f"erro ao enviar ao Drive: {msg}"
                    if ok:
                        md5s[md5] = nome
            except Exception as e:  # noqa: BLE001 - registra e segue para o próximo
                mb, situacao = "", f"erro ao baixar: {e}"
            if situacao != "copiado":
                print("   ", situacao, file=sys.stderr)
            linhas.append([nome, nome_sp, paginas, mb, url, situacao, md5])
            local.unlink(missing_ok=True)
            time.sleep(PAUSA)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    saida = io.StringIO()
    w = csv.writer(saida)
    w.writerow(COLUNAS)
    w.writerows(linhas)
    if a.simular:
        print(saida.getvalue()[:1500])
    else:
        csv_local = Path(tempfile.gettempdir()) / "_indice_omron.csv"
        csv_local.write_text(saida.getvalue(), encoding="utf-8")
        ok, msg = rclone("copyto", str(csv_local), f"{alvo}:_indice.csv")
        print("Índice gravado no Drive." if ok else f"Falha ao gravar o índice: {msg}")
        csv_local.unlink(missing_ok=True)

    conta = {}
    for linha in linhas:
        chave = linha[5].split(":")[0]
        conta[chave] = conta.get(chave, 0) + 1
    print("\nResumo:", json.dumps(conta, ensure_ascii=False))


if __name__ == "__main__":
    main()
