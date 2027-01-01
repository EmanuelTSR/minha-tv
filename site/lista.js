// Lê a lista M3U. Mesmo formato de canal que site/gerar_site.py entrega à tela, mais "h": cabeçalhos do canal.
var lerLista = texto => {
  const canais = [];
  let info = null, h = {};
  for (const linha of texto.split(/\r?\n/).map(l => l.trim())) {
    if (linha.startsWith('#EXTINF')) { info = linha; h = {} }
    else if (linha.startsWith('#EXTVLCOPT:')) {
      const [, chave, valor] = linha.match(/^#EXTVLCOPT:([^=]+)=(.*)$/) || [];
      if (chave === 'http-referrer') h.Referer = valor;
      if (chave === 'http-user-agent') h['User-Agent'] = valor;
    } else if (linha && !linha.startsWith('#') && info) {
      if (/^https?:\/\//.test(linha)) {
        const a = Object.fromEntries([...info.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
        const c = {n: info.replace(/^#EXTINF:\S+(\s+[\w-]+="[^"]*")*\s*,/, ''), u: linha, l: a['tvg-logo'] || '',
          g: a['group-title'] || '', p: (a['tvg-id']?.split('@')[0].match(/\.([a-z]{2})$/)?.[1] || 'br').toUpperCase()};
        const pluto = linha.match(/\/plu-([0-9a-f]+)\.m3u8/);
        if (pluto) c.pl = pluto[1];
        if (Object.keys(h).length) c.h = h;
        canais.push(c);
      }
      info = null;
    }
  }
  return canais;
};
if (typeof module !== 'undefined') module.exports = {lerLista};
