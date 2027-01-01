#!/usr/bin/env python3
"""Gera o site em um arquivo só, a partir de lista.m3u e filmes.json.

python3 site/gerar_site.py [saida.html]
"""
import json
import re
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent))
from gerar_lista import ler_m3u  # noqa: E402


def canais():
    for c in ler_m3u((AQUI.parent / "lista.m3u").read_text("utf-8")):
        if not re.match(r"https?://", c["url"]):
            continue
        a = c["atributos"]
        pluto = re.search(r"/plu-([0-9a-f]+)\.m3u8", c["url"])
        pais = re.search(r"\.([a-z]{2})$", c["id"])
        canal = {"n": c["nome"], "u": c["url"], "l": a.get("tvg-logo", ""), "g": a.get("group-title", ""),
                 "p": pais[1].upper() if pais else "BR"}
        if pluto:
            canal["pl"] = pluto[1]
        if any("referrer" in o for o in c["opcoes"]):  # navegador não deixa escolher o referrer
            canal["x"] = 1
        yield canal


def main():
    dados = {"canais": list(canais()), "filmes": json.loads((AQUI / "filmes.json").read_text("utf-8"))}
    texto = json.dumps(dados, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    hls = (AQUI / "hls.min.js").read_text("utf-8").replace("</script", "<\\/script")
    hls = re.sub(r"\n//# sourceMappingURL=.*", "", hls)
    pagina = (AQUI / "modelo.html").read_text("utf-8").replace("/*HLS*/", hls).replace("/*LISTA*/", (AQUI / "lista.js").read_text("utf-8")).replace("/*DADOS*/", texto)
    saida = Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / "index.html"
    saida.write_text(pagina, "utf-8")
    print(f"{saida}: {len(dados['canais'])} canais, {sum(len(g['itens']) for g in dados['filmes'])} filmes, {len(pagina) // 1024} KB")


if __name__ == "__main__":
    main()
