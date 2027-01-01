// Abre o app com canais falsos locais: um exige Referer e User-Agent, nenhum libera CORS, um está fora do ar.
const {_electron} = require('playwright-core'), assert = require('assert');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const raiz = path.join(__dirname, '..');
(async () => {
  let lista = '', vistos = [];
  const srv = http.createServer((q, r) => {
    if (q.url === '/lista.m3u') return r.end(lista);
    const [, canal, arq] = q.url.split('/');
    if (canal === 'trancado') { vistos.push(q.headers); if (q.headers.referer !== 'https://emissora.exemplo/' || q.headers['user-agent'] !== 'Teste/1') { r.statusCode = 403; return r.end() } }
    if (!['livre', 'trancado'].includes(canal)) { r.statusCode = 404; return r.end() }
    const b = fs.readFileSync(path.join(__dirname, path.basename(arq))), f = /bytes=(\d+)-(\d+)/.exec(q.headers.range || '');
    if (!f) return r.end(b);
    r.writeHead(206, {'Content-Range': `bytes ${f[1]}-${f[2]}/${b.length}`}); r.end(b.subarray(+f[1], +f[2] + 1));
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${srv.address().port}`, base2 = base.replace('127.0.0.1', 'localhost');
  const canal = (n, u, op = '') => `#EXTINF:-1 tvg-id="X.br" group-title="Notícias",${n}\n${op}${u}\n`;
  lista = '#EXTM3U\n' + canal('TV Brasil', base + '/livre/video.m3u8')
    + canal('Trancado', base2 + '/trancado/video.m3u8', '#EXTVLCOPT:http-referrer=https://emissora.exemplo/\n#EXTVLCOPT:http-user-agent=Teste/1\n')
    + canal('Fora do ar', base + '/nada/video.m3u8');
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'minhatv-'));
  const env = {...process.env, MINHA_TV_LISTA: base + '/lista.m3u', MINHA_TV_DADOS: dados, NO_PROXY: 'localhost,127.0.0.1', no_proxy: 'localhost,127.0.0.1'};
  const abrir = () => _electron.launch({executablePath: process.env.MINHA_TV_EXE || require('electron'), args: [...(process.env.MINHA_TV_EXE ? [] : [raiz]), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env});
  const tocando = (p, n) => p.waitForFunction(n => document.querySelector('#titulo b').textContent === n && document.querySelector('video')?.currentTime > 0.5 && document.querySelector('video').videoWidth === 320, n, {timeout: 20000});
  let a = await abrir(), p = await a.firstWindow();
  await tocando(p, 'TV Brasil'); console.log('ok: abre tocando, com som', await p.evaluate(() => !document.querySelector('video').muted));
  assert.equal(await p.locator('#canais button').count(), 3);
  await p.locator('#canais button', {hasText: 'Trancado'}).click(); await tocando(p, 'Trancado');
  assert(vistos.every(h => !h.origin)); console.log('ok: canal que exige cabeçalhos');
  if (process.env.FOTO) await p.screenshot({path: process.env.FOTO});
  await p.click('#prox'); await p.getByText('Fora do ar não abriu').waitFor({timeout: 20000}); console.log('ok: aviso de canal fora do ar');
  await p.fill('#filtro', 'bras'); assert.equal(await p.locator('#canais button').count(), 1); console.log('ok: busca na lista');
  await p.locator('#canais button').click(); await tocando(p, 'TV Brasil');
  await p.click('#voltar'); await p.locator('#tela').waitFor({state: 'hidden'}); await p.click('nav [data-aba=ajustes]');
  await p.getByText('Testar todos os canais').click(); await p.getByText('2 canais responderam, 1 não abriram').waitFor({timeout: 15000}); console.log('ok: teste de canais');
  await a.close(); srv.close();
  a = await abrir(); p = await a.firstWindow(); await p.locator('#canais button').first().waitFor({state: 'attached'});
  assert.equal(await p.locator('#canais button').count(), 3); console.log('ok: sem internet usa a última lista');
  await a.close();
  // a leitura da lista em JavaScript dá o mesmo que a do Python
  const t = fs.readFileSync(path.join(raiz, 'tela.html'), 'utf-8').match(/<script id="dados"[^>]*>(.*?)<\/script>/s)[1];
  const js = require('../lista').lerLista(fs.readFileSync(path.join(raiz, 'lista.m3u'), 'utf-8')).map(({h, ...c}) => h?.Referer ? {...c, x: 1} : c);
  assert.deepEqual(js, JSON.parse(t).canais); console.log('ok: lista real com', js.length, 'canais');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1) });
