#!/usr/bin/env python3
"""Gera lista.m3u a partir do iptv-org, seguindo config.json. Só usa a biblioteca padrão.

python3 gerar_lista.py            gera lista.m3u
python3 gerar_lista.py --testar   também gera lista-testada.m3u, só com os links que responderam
"""
import csv
import io
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

PASTA = Path(__file__).resolve().parent
RAW = "https://raw.githubusercontent.com/iptv-org"
FONTES = ["br.m3u", "br_samsung.m3u", "br_pluto.m3u"]
AGENTE = "Mozilla/5.0"
GRUPOS = [  # a primeira categoria que o canal tiver define o grupo
    ("news", "Notícias"), ("sports", "Esportes"), ("kids", "Infantil"), ("religious", "Religiosos"),
    ("animation", "Animação"), ("movies", "Filmes"), ("series", "Séries"), ("classic", "Séries"),
    ("comedy", "Comédia"), ("music", "Música"), ("documentary", "Documentários"),
    ("legislative", "Públicos e legislativos"), ("public", "Públicos e legislativos"),
    ("education", "Educação e cultura"), ("culture", "Educação e cultura"), ("outdoor", "Campo e natureza"),
    ("cooking", "Estilo de vida"), ("lifestyle", "Estilo de vida"),
]
PADRAO = "TV aberta e variedades"


def baixar(url):
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE})
    with urllib.request.urlopen(pedido, timeout=60) as r:
        return r.read().decode("utf-8")


def ler_m3u(texto):
    info, opcoes = None, []
    for linha in map(str.strip, texto.splitlines()):
        if linha.startswith("#EXTINF"):
            info, opcoes = linha, []
        elif linha.startswith("#EXTVLCOPT"):
            opcoes.append(linha)
        elif linha and not linha.startswith("#") and info:
            atributos = dict(re.findall(r'([\w-]+)="([^"]*)"', info))
            nome = re.sub(r'^#EXTINF:\S+(\s+[\w-]+="[^"]*")*\s*,', "", info)
            yield {"id": atributos.pop("tvg-id", "").split("@")[0], "nome": nome,
                   "atributos": atributos, "opcoes": opcoes, "url": linha}
            info = None


def servidor_recusado(url, config):
    host = urlsplit(url).hostname or ""
    if re.fullmatch(r"[\d.]+", host) and not config["permitir_servidores_por_ip"]:
        return True
    return any(host == s or host.endswith("." + s) for s in config["remover_servidores"])


def grupo(canal, categorias, config):
    if canal["id"] in config["mudar_grupo"]:
        return config["mudar_grupo"][canal["id"]]
    for chave, nome in GRUPOS:
        if chave in categorias:
            return nome
    return "Pluto TV" if canal["pluto"] else PADRAO


def montar(canais, config):
    linhas = [f'#EXTM3U url-tvg="{config["link_do_guia"]}" x-tvg-url="{config["link_do_guia"]}"']
    for c in canais:
        atributos = {"tvg-id": c["pluto"] or c["id"], "tvg-logo": c["logo"], "group-title": c["grupo"], **c["atributos"]}
        texto = " ".join(f'{k}="{v}"' for k, v in atributos.items() if v)
        linhas += [f'#EXTINF:-1 {texto},{c["nome"]}', *c["opcoes"], c["url"]]
    return "\n".join(linhas) + "\n"


def responde(canal):
    cabecalhos = {"User-Agent": AGENTE}
    for o in canal["opcoes"]:
        chave, _, valor = o.removeprefix("#EXTVLCOPT:").partition("=")
        nome = {"http-user-agent": "User-Agent", "http-referrer": "Referer"}.get(chave)
        if nome:
            cabecalhos[nome] = valor
    try:
        with urllib.request.urlopen(urllib.request.Request(canal["url"], headers=cabecalhos), timeout=15) as r:
            return r.read(4096).lstrip(b"\xef\xbb\xbf \r\n").startswith(b"#EXTM3U")
    except Exception:
        return False


def main():
    config = json.loads((PASTA / "config.json").read_text("utf-8"))
    dados = {r["id"]: r for r in csv.DictReader(io.StringIO(baixar(f"{RAW}/database/master/data/channels.csv")))}
    logos = {}
    for r in csv.DictReader(io.StringIO(baixar(f"{RAW}/database/master/data/logos.csv"))):
        if r["in_use"] == "TRUE" or r["channel"] not in logos:
            logos.setdefault(r["channel"], r["url"])

    escolhidos, fora = {}, set()
    for fonte in FONTES:
        for c in ler_m3u(baixar(f"{RAW}/iptv/master/streams/{fonte}")):
            m = re.search(r"/plu-([0-9a-f]+)\.m3u8", c["url"])
            c["pluto"] = m[1] if m else ""
            chave = c["id"] or c["nome"]
            registro = dados.get(c["id"], {})
            if (c["id"] in config["remover_canais"] or registro.get("is_nsfw") == "TRUE"
                    or servidor_recusado(c["url"], config)):
                fora.add(chave)
                continue
            # fica o primeiro link HTTPS e 24/7 de cada canal
            c["nota"] = (c["url"].startswith("https"), "[Not 24/7]" not in c["nome"])
            if chave in escolhidos and escolhidos[chave]["nota"] >= c["nota"]:
                continue
            c["grupo"] = grupo(c, registro.get("categories", "").split(";"), config)
            c["logo"] = logos.get(c["id"], "")
            if not c["logo"] and c["pluto"]:
                c["logo"] = f'https://images.pluto.tv/channels/{c["pluto"]}/colorLogoPNG.png'
            c["nome"] = re.sub(r"\s*(\(\d+[pi]\)|\[[^\]]+\])", "", c["nome"]).strip()
            escolhidos[chave] = c
    for e in config["canais_extras"]:  # {"nome", "url", "grupo", "logo"}
        escolhidos[e["nome"]] = {"id": "", "pluto": "", "atributos": {}, "opcoes": [], "logo": "",
                                 "grupo": "Meus canais", **e}

    canais = sorted(escolhidos.values(), key=lambda c: (c["grupo"], c["nome"].casefold()))
    if len(canais) < config["minimo_de_canais"]:
        sys.exit(f"Só {len(canais)} canais encontrados; mantive a lista anterior.")
    (PASTA / "lista.m3u").write_text(montar(canais, config), "utf-8")
    print(f"lista.m3u: {len(canais)} canais; {len(fora - set(escolhidos))} canais ficaram de fora")

    if "--testar" in sys.argv:
        with ThreadPoolExecutor(20) as p:
            bons = [c for c, ok in zip(canais, p.map(responde, canais)) if ok]
        (PASTA / "lista-testada.m3u").write_text(montar(bons, config), "utf-8")
        print(f"lista-testada.m3u: {len(bons)} de {len(canais)} links responderam")


if __name__ == "__main__":
    main()
