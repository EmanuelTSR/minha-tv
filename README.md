# Minha TV

Lista M3U de canais abertos em português (Brasil, Portugal e África), gerada a partir do [iptv-org](https://github.com/iptv-org/iptv) com as escolhas de `config.json`.

- `lista.m3u`: a lista para abrir no app de TV.
- `gerar_lista.py`: gera a lista. Precisa só de Python 3.9 ou mais novo.
- `.github/workflows/atualizar.yml`: refaz a lista todo dia às 6h30 (Brasília), quando os arquivos estão em um repositório do GitHub.

## Mudar os canais (`config.json`)

- `remover_canais`: códigos de canais a tirar, como `"SBTKids.br"`. Para canal sem código, use `remover_servidores`.
- `remover_servidores`: endereços de servidores a recusar.
- `permitir_servidores_por_ip`: links que apontam para um número de IP ficam de fora, porque não dá para saber quem transmite.
- `mudar_grupo`: por exemplo `{"TVCultura.br": "Favoritos"}`.
- `canais_extras`: por exemplo `[{"nome": "Meu canal", "url": "https://...", "grupo": "Meus canais"}]`.
- `preferir_servidores`: servidores oficiais que ganham quando o canal tem mais de um link.

## Testar os links

`python3 gerar_lista.py --testar` cria `lista-testada.m3u` só com os links que responderam na sua internet e mostra por que os outros não abriram. O mesmo teste roda no GitHub em Actions > Testar canais, mas de fora do Brasil, onde alguns canais são bloqueados.

O guia de programação cobre só os canais da Pluto TV.

## Site

`python3 site/gerar_site.py` cria `site/index.html`, uma página só com os canais de `lista.m3u`, busca, favoritos, player e os filmes de `site/filmes.json` (domínio público ou licença aberta, no Internet Archive).

O player usa [hls.js](https://github.com/video-dev/hls.js) 1.7.5 (licença Apache 2.0, em `site/hls.LICENSE.txt`).
