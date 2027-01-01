// Testa a página do app Android no navegador, com o player nativo simulado. node android/teste/tela.js
const assert = require('assert'), path = require('path');
const {chromium} = require('playwright-core');
const pagina = 'file://' + path.join(__dirname, '../app/src/main/assets/tela.html');
(async () => {
  const b = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {});
  for (const tv of [true, false]) {
    const p = await b.newPage({viewport: tv ? {width: 960, height: 540} : {width: 390, height: 800}, hasTouch: !tv});
    const erros = []; p.on('pageerror', e => erros.push(e.message));
    await p.route(/^https?:/, r => r.abort());
    await p.addInitScript(tv => {
      window.chamadas = [];
      const nome = ['TV Brasil', 'Dois', 'Falha', 'Quatro'];
      const op = '#EXTVLCOPT:http-referrer=https://e.exemplo/\n';
      const lista = '#EXTM3U\n' + nome.map((n, i) => `#EXTINF:-1 tvg-id="${n}.br" group-title="Notícias",${n}\n${i === 1 ? op : ''}http://x/${n}.m3u8`).join('\n');
      const n = window.nativo = {tv: () => tv, lista: () => lista, area: (...a) => { n.ret = a }, parar() {}, imersivo() {}, deitar: s => chamadas.push('deitar ' + s),
        tocar: (u, h) => { chamadas.push(u.split('/').pop() + ' ' + h); setTimeout(() => aoPlayer(u.includes('Falha') ? 'erro' : 'tocando', u), 30) },
        testar: (id, u) => setTimeout(() => aoTestar(id, !u.includes('Falha')), 5)};
    }, tv);
    await p.goto(pagina); await p.waitForTimeout(150);
    const titulo = () => p.textContent('#titulo b'), cheia = () => p.evaluate(() => document.querySelector('#tela').classList.contains('cheia'));
    const tecla = async k => { await p.keyboard.press(k); await p.waitForTimeout(80) };
    const voltar = async () => { const r = await p.evaluate(() => aoVoltar()); await p.waitForTimeout(50); return r };
    assert.equal(await titulo(), 'TV Brasil'); assert.equal(await cheia(), tv);
    if (process.env.FOTO) await p.screenshot({path: `${process.env.FOTO}-${tv}-1.png`});
    if (tv) {
      assert.deepEqual(await p.evaluate(() => nativo.ret), [0, 0, 960, 540]);
      await tecla('ArrowUp'); assert.equal(await titulo(), 'Dois');
      assert((await p.evaluate(() => chamadas)).includes('Dois.m3u8 {"Referer":"https://e.exemplo/"}'));
      await tecla('ArrowDown'); assert.equal(await titulo(), 'TV Brasil');
      await tecla('Enter'); assert.equal(await cheia(), false);
      assert.equal(await p.evaluate(() => document.activeElement.textContent), 'TV Brasil');
      if (process.env.FOTO) await p.screenshot({path: `${process.env.FOTO}-${tv}-2.png`});
      await tecla('ArrowDown'); await tecla('Enter'); assert.equal(await titulo(), 'Dois'); assert.equal(await cheia(), true);
      await tecla('ArrowUp'); assert.equal(await titulo(), 'Falha'); assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Próximo canal');
      await tecla('Enter'); assert.equal(await titulo(), 'Quatro');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'palco');
      await p.evaluate(() => aoZapear(1)); await p.waitForTimeout(80); assert.equal(await titulo(), 'TV Brasil'); // tecla de canal
    } else {
      await p.locator('#canais button', {hasText: 'Dois'}).click(); await p.waitForTimeout(80); assert.equal(await titulo(), 'Dois'); assert.equal(await cheia(), false);
      await p.click('#cheia'); await p.setViewportSize({width: 800, height: 390}); await p.waitForTimeout(80); assert.equal(await cheia(), true);
      assert(!(await p.locator('.topo').isVisible())); await p.locator('#palco').click(); assert(await p.locator('.topo').isVisible());
      if (process.env.FOTO) await p.screenshot({path: `${process.env.FOTO}-${tv}-2.png`});
      assert.equal(await voltar(), true); assert.equal(await cheia(), false); await p.setViewportSize({width: 390, height: 800});
      assert.deepEqual(await p.evaluate(() => chamadas.filter(c => c.startsWith('deitar'))), ['deitar true', 'deitar false']);
    }
    for (let i = 0; i < 3 && await p.locator('#tela').isVisible(); i++) assert.equal(await voltar(), true);
    assert(await p.locator('#tela').isHidden()); assert(await p.locator('#corpo').isVisible());
    if (process.env.FOTO) await p.screenshot({path: `${process.env.FOTO}-${tv}-3.png`});
    if (tv) { // dá para chegar em tudo pelo controle
      for (let i = 0; i < 12; i++) await tecla('ArrowUp');
      await tecla('ArrowLeft'); await tecla('ArrowLeft'); await tecla('ArrowLeft');
      const vistos = []; for (let i = 0; i < 4; i++) { vistos.push(await p.evaluate(() => document.activeElement.textContent || document.activeElement.id)); await tecla('ArrowRight') }
      assert.deepEqual(vistos, ['Ao vivo', 'Filmes', 'Ajustes', 'busca']);
      await tecla('ArrowLeft'); await tecla('ArrowDown'); assert(!['BODY', 'NAV'].includes(await p.evaluate(() => document.activeElement.tagName)));
    }
    await p.click('nav [data-aba=ajustes]'); await p.getByText('Testar todos os canais').click(); await p.getByText('3 canais responderam, 1 não abriram').waitFor({timeout: 5000});
    await p.click('nav [data-aba=filmes]'); await p.locator('.filme').first().click(); assert.match(await p.getAttribute('iframe', 'src'), /autoplay=1/);
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('nativo')), false);
    await voltar(); assert(await p.locator('#tela').isHidden());
    await voltar(); assert.equal(await voltar(), false);
    assert.deepEqual(erros, []); console.log('ok:', tv ? 'TV com controle' : 'celular com toque');
    await p.close();
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1) });
