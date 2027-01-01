const {app, BrowserWindow, ipcMain, net, powerSaveBlocker, session, shell} = require('electron');
const fs = require('fs'), path = require('path');
const {lerLista} = require('./lista');

const LISTA = process.env.MINHA_TV_LISTA || 'https://raw.githubusercontent.com/EmanuelTSR/minha-tv/main/lista.m3u';
if (process.env.MINHA_TV_DADOS) app.setPath('userData', process.env.MINHA_TV_DADOS);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// lista do dia pela internet; sem internet, a última que abriu; na primeira vez, a que veio no app
async function carregar() {
  const copia = path.join(app.getPath('userData'), 'lista.m3u');
  try {
    const r = await net.fetch(LISTA, {signal: AbortSignal.timeout(8000), cache: 'no-cache'});
    const texto = await r.text(), canais = lerLista(texto);
    if (!r.ok || !canais.length) throw new Error('lista vazia');
    fs.writeFileSync(copia, texto);
    return canais;
  } catch (e) { console.error('lista online:', e.message) }
  for (const arquivo of [copia, path.join(__dirname, 'lista.m3u')]) {
    try { const canais = lerLista(fs.readFileSync(arquivo, 'utf-8')); if (canais.length) return canais } catch {}
  }
  return [];
}

// O que um navegador comum não deixa fazer: mandar os cabeçalhos que o canal pede
// e ler a resposta de servidores que não liberam outros sites (CORS).
function liberarCanais(ses, canais) {
  const host = u => { try { return new URL(u).host } catch { return '' } };
  const porHost = new Map(canais.filter(c => c.h).map(c => [host(c.u), c.h]));
  let atual = null;
  ipcMain.on('tocando', (_, url) => { atual = canais.find(c => c.u === url)?.h || null });
  const filtro = {urls: ['http://*/*', 'https://*/*']};
  const deVideo = d => d.resourceType === 'xhr' || d.resourceType === 'media';
  const daTela = d => !d.frame || d.frame.url.startsWith('file:');
  ses.webRequest.onBeforeSendHeaders(filtro, (d, ok) => {
    const h = d.requestHeaders;
    if (deVideo(d) && daTela(d)) {
      delete h.Origin;
      const extra = porHost.get(host(d.url)) || atual;
      if (extra) Object.assign(h, extra);
    }
    ok({requestHeaders: h});
  });
  ses.webRequest.onHeadersReceived(filtro, (d, ok) => {
    const h = d.responseHeaders;
    if (deVideo(d) && daTela(d)) {
      for (const k of Object.keys(h)) if (/^access-control-allow-(origin|credentials)$/i.test(k)) delete h[k];
      h['Access-Control-Allow-Origin'] = ['*'];
    }
    ok({responseHeaders: h});
  });
}

async function abrir() {
  const ses = session.defaultSession;
  // alguns servidores recusam o nome "Electron" no identificador
  ses.setUserAgent(ses.getUserAgent().replace(/ (minha-tv|Minha TV|Electron)\/\S+/g, ''));
  ses.setPermissionRequestHandler((_, tipo, ok) => ok(['fullscreen', 'clipboard-sanitized-write'].includes(tipo)));
  const janela = new BrowserWindow({
    width: 1280, height: 760, minWidth: 420, minHeight: 480, title: 'Minha TV', backgroundColor: '#101418', autoHideMenuBar: true,
    webPreferences: {preload: path.join(__dirname, 'ponte.js')},
  });
  janela.removeMenu();
  janela.webContents.setWindowOpenHandler(({url}) => { if (url.startsWith('https://')) shell.openExternal(url); return {action: 'deny'} });
  janela.webContents.on('will-navigate', e => e.preventDefault());
  let acordada;
  janela.webContents.on('media-started-playing', () => { acordada ??= powerSaveBlocker.start('prevent-display-sleep') });
  janela.webContents.on('media-paused', () => { if (acordada !== undefined) powerSaveBlocker.stop(acordada); acordada = undefined });
  const canais = await carregar();
  ipcMain.on('canais', e => { e.returnValue = canais });
  liberarCanais(ses, canais);
  await janela.loadFile('tela.html');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { const [j] = BrowserWindow.getAllWindows(); if (j) { if (j.isMinimized()) j.restore(); j.focus() } });
  app.whenReady().then(abrir);
  app.on('window-all-closed', () => app.quit());
}
