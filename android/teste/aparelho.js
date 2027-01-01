// Testa o app instalado em um aparelho ou emulador ligado ao adb, com canais falsos servidos por este computador.
const {_android} = require('playwright-core'), assert = require('assert'), {PNG} = require('pngjs');
const fs = require('fs'), http = require('http'), path = require('path');
const amostra = path.join(__dirname, '../../computador/teste'), PKG = 'tv.minha.app';
(async () => {
  let lista = '', p;
  const srv = http.createServer((q, r) => {
    if (q.url === '/lista.m3u') return r.end(lista);
    const [, canal, arq] = q.url.split('/');
    if (canal === 'trancado' && (q.headers.referer !== 'https://emissora.exemplo/' || q.headers['user-agent'] !== 'Teste/1')) { r.statusCode = 403; return r.end() }
    if (!['livre', 'trancado'].includes(canal)) { r.statusCode = 404; return r.end() }
    const b = fs.readFileSync(path.join(amostra, path.basename(arq))), f = /bytes=(\d+)-(\d+)/.exec(q.headers.range || '');
    if (!f) return r.end(b);
    r.writeHead(206, {'Content-Range': `bytes ${f[1]}-${f[2]}/${b.length}`}); r.end(b.subarray(+f[1], +f[2] + 1));
  });
  await new Promise(ok => srv.listen(0, ok));
  const base = `http://10.0.2.2:${srv.address().port}`;
  const canal = (n, u, op = '') => `#EXTINF:-1 tvg-id="X.br" group-title="Notícias",${n}\n${op}${base}/${u}\n`;
  lista = '#EXTM3U\n' + canal('TV Brasil', 'livre/video.m3u8') + canal('Trancado', 'trancado/video.m3u8', '#EXTVLCOPT:http-referrer=https://emissora.exemplo/\n#EXTVLCOPT:http-user-agent=Teste/1\n') + canal('Fora do ar', 'nada/video.m3u8');
  const [d] = await _android.devices(); d.setDefaultTimeout(60000);
  const sh = async c => (await d.shell(c)).toString();
  const foto = async n => { fs.mkdirSync('fotos', {recursive: true}); return d.screenshot({path: `fotos/${process.env.NOME || 'aparelho'}-${n}.png`}) };
  // o vídeo de teste tem barras de cores vivas: confere na foto se ele aparece dentro da área do player
  const videoVisivel = async (n, tentativas = 4) => {
    const r = await p.evaluate(() => { const q = document.querySelector('#palco').getBoundingClientRect(), d = devicePixelRatio; return [q.left * d, (q.top + screen.height - innerHeight) * d, q.width * d, q.height * d] });
    const f = PNG.sync.read(await foto(n)); let vivos = 0, total = 0;
    for (let y = r[1] + r[3] * .3; y < r[1] + r[3] * .6; y += 7) for (let x = r[0] + r[2] * .3; x < r[0] + r[2] * .7; x += 7) {
      const i = 4 * (Math.floor(y) * f.width + Math.floor(x)), c = [f.data[i], f.data[i + 1], f.data[i + 2]]; total++;
      if (Math.max(...c) - Math.min(...c) > 120) vivos++;
    }
    console.log(`foto ${n}: ${f.width}x${f.height}, player em ${r.map(Math.round)}, cores vivas ${Math.round(100 * vivos / total)}%`);
    if (vivos / total > .5) return;
    assert(tentativas > 1, 'o vídeo não aparece');
    await new Promise(r => setTimeout(r, 700)); await videoVisivel(n, tentativas - 1); // o primeiro quadro pode atrasar
  };
  const abrir = async () => { await sh(`am start -W -n ${PKG}/.Principal --es lista ${base}/lista.m3u`); return (await d.webView({pkg: PKG})).page() };
  await sh(`pm clear ${PKG}`); await sh('settings put secure immersive_mode_confirmations confirmed'); // aviso do Android que cobre a tela
  p = await abrir(); const tv = await p.evaluate(() => nativo.tv());
  console.log('TV:', tv, await p.evaluate(() => navigator.userAgent + ' ' + innerWidth + 'x' + innerHeight));
  const tocou = n => p.waitForFunction(n => document.querySelector('#titulo b').textContent === n && document.querySelector('#aviso').hidden, n, {timeout: 40000});
  const tecla = async k => { await sh('input keyevent ' + k); await new Promise(r => setTimeout(r, 700)) };
  const cheia = () => p.evaluate(() => document.querySelector('#tela').classList.contains('cheia'));
  await tocou('TV Brasil'); await videoVisivel('1'); console.log('ok: abre tocando');
  if (tv) {
    assert(await cheia());
    await tecla('DPAD_UP'); await tocou('Trancado'); console.log('ok: controle troca de canal; canal que exige cabeçalhos');
    await tecla('DPAD_CENTER'); assert(!(await cheia())); await videoVisivel('2');
    await tecla('DPAD_DOWN'); await tecla('DPAD_CENTER');
  } else {
    await p.locator('#canais button', {hasText: 'Trancado'}).click(); await tocou('Trancado'); await videoVisivel('2'); console.log('ok: canal que exige cabeçalhos');
    await p.click('#cheia'); await p.waitForFunction(() => innerWidth > innerHeight); await new Promise(r => setTimeout(r, 1500)); assert(await cheia()); await videoVisivel('deitado');
    await tecla('BACK'); await p.waitForFunction(() => innerWidth < innerHeight, null, {timeout: 15000}).catch(async e => { console.log(await p.evaluate(() => document.querySelector('#tela').className + innerWidth + 'x' + innerHeight), await sh('dumpsys window | grep -iE "mCurrentFocus|mUserRotation|mLastOrientation|mCurrentAppOrientation"')); throw e }); assert(!(await cheia())); console.log('ok: tela cheia e voltar');
    await p.locator('#canais button', {hasText: 'Fora do ar'}).click();
  }
  await p.getByText('Fora do ar não abriu').waitFor({timeout: 40000}); await foto('3'); console.log('ok: aviso de canal fora do ar');
  await tecla('HOME'); await sh(`am start -W -n ${PKG}/.Principal`); await new Promise(r => setTimeout(r, 1500));
  await tecla('BACK'); assert(await p.evaluate(() => document.querySelector('#tela').hidden)); await foto('4');
  await p.locator('nav [data-aba=ajustes]').click(); await p.getByText('Testar todos os canais').click();
  await p.getByText('2 canais responderam, 1 não abriram').waitFor({timeout: 30000}); console.log('ok: teste de canais');
  await tecla('BACK'); await tecla('BACK'); await new Promise(r => setTimeout(r, 1500));
  assert(!/topResumedActivity.*tv\.minha\.app/.test(await sh('dumpsys activity activities'))); console.log('ok: voltar sai do app');
  const falhas = (await sh('logcat -d -b crash')).includes(PKG); assert(!falhas, 'o app caiu');
  process.exit(0);
})().catch(async e => { console.error(e); try { const [d] = await _android.devices(); fs.mkdirSync('fotos', {recursive: true}); await d.screenshot({path: 'fotos/erro.png'}); console.log((await d.shell('logcat -d -t 150 *:W')).toString().slice(-6000)) } catch {} process.exit(1) });
