package tv.minha.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** O player nativo fica atrás e a página (assets/tela.html) fica na frente, transparente onde o vídeo aparece. */
@OptIn(markerClass = UnstableApi.class)
public class Principal extends Activity {
    private static final String LISTA = "https://raw.githubusercontent.com/EmanuelTSR/minha-tv/main/lista.m3u";
    private static final String AGENTE = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36";

    private final ExecutorService tarefas = Executors.newFixedThreadPool(9);
    private FrameLayout raiz;
    private PlayerView tela;
    private WebView pagina;
    private ExoPlayer player;
    private View filmeCheio;
    private WebChromeClient.CustomViewCallback fecharFilme;
    private volatile String lista = "";
    private String tocando;
    private Map<String, String> cabecalhos = new HashMap<>();
    private boolean jaTocou;
    private int tentativas;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        raiz = new FrameLayout(this);
        raiz.setFitsSystemWindows(true);
        raiz.setBackgroundColor(Color.BLACK);
        tela = new PlayerView(this);
        tela.setUseController(false);
        tela.setFocusable(false);
        raiz.addView(tela, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        pagina = new WebView(this);
        pagina.setBackgroundColor(Color.TRANSPARENT);
        raiz.addView(pagina, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        setContentView(raiz);

        boolean deTeste = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(deTeste);
        WebSettings s = pagina.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false); // file:///android_asset continua liberado
        s.setMediaPlaybackRequiresUserGesture(false);
        pagina.addJavascriptInterface(new Ponte(), "nativo");
        pagina.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest pedido) {
                if (!pedido.isForMainFrame()) return false;
                if ("https".equals(pedido.getUrl().getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, pedido.getUrl()));
                    } catch (android.content.ActivityNotFoundException semNavegador) { /* comum em TV */ }
                }
                return true;
            }
        });
        pagina.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View v, CustomViewCallback fechar) {
                filmeCheio = v;
                fecharFilme = fechar;
                raiz.addView(v, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
                imersivo(true);
            }

            @Override
            public void onHideCustomView() {
                raiz.removeView(filmeCheio);
                filmeCheio = null;
                imersivo(false);
                pagina.requestFocus();
            }
        });

        String origem = deTeste && getIntent().hasExtra("lista") ? getIntent().getStringExtra("lista") : LISTA;
        tarefas.execute(() -> {
            lista = carregarLista(origem);
            runOnUiThread(() -> {
                pagina.loadUrl("file:///android_asset/tela.html");
                pagina.requestFocus();
            });
        });
    }

    /** Lista do dia pela internet; sem internet, a última que abriu; na primeira vez, a que veio no app. */
    private String carregarLista(String origem) {
        File copia = new File(getFilesDir(), "lista.m3u");
        try {
            byte[] b = baixar(origem, new HashMap<>(), 8 << 20);
            String texto = new String(b, StandardCharsets.UTF_8);
            if (!texto.contains("#EXTINF")) throw new IOException("lista vazia");
            try (FileOutputStream f = new FileOutputStream(copia)) { f.write(b); }
            return texto;
        } catch (IOException semInternet) {
            try (InputStream f = copia.exists() ? new FileInputStream(copia) : getAssets().open("lista.m3u")) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] parte = new byte[16384];
                for (int n; (n = f.read(parte)) > 0; ) b.write(parte, 0, n);
                return b.toString("UTF-8");
            } catch (IOException e) {
                return "";
            }
        }
    }

    private DefaultHttpDataSource.Factory fonte(Map<String, String> h) {
        Map<String, String> outros = new HashMap<>(h);
        String agente = outros.remove("User-Agent");
        return new DefaultHttpDataSource.Factory().setUserAgent(agente == null ? AGENTE : agente)
                .setAllowCrossProtocolRedirects(true).setConnectTimeoutMs(8000).setReadTimeoutMs(8000)
                .setDefaultRequestProperties(outros);
    }

    private byte[] baixar(String url, Map<String, String> h, int maximo) throws IOException {
        DefaultHttpDataSource d = fonte(h).createDataSource();
        try {
            d.open(new DataSpec(Uri.parse(url)));
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] parte = new byte[Math.min(maximo, 16384)];
            for (int n; b.size() < maximo && (n = d.read(parte, 0, parte.length)) != C.RESULT_END_OF_INPUT; ) b.write(parte, 0, n);
            return b.toByteArray();
        } finally {
            d.close();
        }
    }

    private static Map<String, String> ler(String json) {
        Map<String, String> h = new HashMap<>();
        try {
            JSONObject o = new JSONObject(json);
            for (Iterator<String> i = o.keys(); i.hasNext(); ) {
                String k = i.next();
                h.put(k, o.getString(k));
            }
        } catch (JSONException e) { /* sem cabeçalhos */ }
        return h;
    }

    private void avisar(String funcao, Object... dados) {
        StringBuilder js = new StringBuilder("window." + funcao + "&&" + funcao + "(");
        for (int i = 0; i < dados.length; i++) {
            js.append(i > 0 ? "," : "").append(dados[i] instanceof String ? JSONObject.quote((String) dados[i]) : dados[i]);
        }
        pagina.evaluateJavascript(js.append(")").toString(), null);
    }

    private void iniciar() {
        soltar();
        String url = tocando;
        player = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(this).setDataSourceFactory(fonte(cabecalhos)))
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
                .setHandleAudioBecomingNoisy(true).build();
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean sim) {
                if (sim) {
                    jaTocou = true;
                    tentativas = 0;
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    avisar("aoPlayer", "tocando", url);
                }
            }

            @Override
            public void onPlayerError(PlaybackException erro) {
                boolean atrasou = erro.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW;
                if ((atrasou || jaTocou) && tentativas++ < 3 && player != null) {
                    player.seekToDefaultPosition();
                    player.prepare();
                } else {
                    avisar("aoPlayer", "erro", url);
                }
            }
        });
        tela.setPlayer(player);
        MediaItem.Builder item = new MediaItem.Builder().setUri(url);
        // muitos links de HLS não terminam em .m3u8
        if (!url.matches("(?i).*\\.(ogg|mp3|aac|mp4)(\\?.*)?$")) item.setMimeType(MimeTypes.APPLICATION_M3U8);
        player.setMediaItem(item.build());
        player.setPlayWhenReady(true);
        player.prepare();
    }

    private void soltar() {
        if (player == null) return;
        tela.setPlayer(null);
        player.release();
        player = null;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @SuppressWarnings("deprecation") // a forma nova só existe do Android 11 em diante
    private void imersivo(boolean sim) {
        getWindow().getDecorView().setSystemUiVisibility(!sim ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        boolean desceu = e.getAction() == KeyEvent.ACTION_DOWN;
        if (k == KeyEvent.KEYCODE_BACK) {
            if (!desceu && !e.isCanceled()) voltar();
            return true;
        }
        if (k == KeyEvent.KEYCODE_CHANNEL_UP || k == KeyEvent.KEYCODE_CHANNEL_DOWN) {
            if (desceu) avisar("aoZapear", k == KeyEvent.KEYCODE_CHANNEL_UP ? 1 : -1);
            return true;
        }
        if (player != null && (k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || k == KeyEvent.KEYCODE_MEDIA_PLAY || k == KeyEvent.KEYCODE_MEDIA_PAUSE)) {
            if (desceu) {
                boolean tocar = k == KeyEvent.KEYCODE_MEDIA_PLAY || (k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE && !player.getPlayWhenReady());
                if (tocar) player.seekToDefaultPosition(); // volta ao vivo
                player.setPlayWhenReady(tocar);
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void voltar() {
        if (filmeCheio != null) {
            fecharFilme.onCustomViewHidden();
            return;
        }
        pagina.evaluateJavascript("window.aoVoltar ? aoVoltar() : false", r -> { if (!"true".equals(r)) finish(); });
    }

    @Override
    @SuppressWarnings("deprecation") // gesto de voltar no celular
    public void onBackPressed() {
        voltar();
    }

    @Override
    protected void onStart() {
        super.onStart();
        pagina.onResume();
        if (tocando != null && player == null) iniciar();
    }

    @Override
    protected void onStop() {
        super.onStop();
        pagina.onPause();
        soltar();
    }

    @Override
    protected void onDestroy() {
        tarefas.shutdownNow();
        raiz.removeView(pagina);
        pagina.destroy();
        super.onDestroy();
    }

    /** Chamado pela página, fora da thread da tela. */
    private class Ponte {
        @JavascriptInterface
        public String lista() {
            return lista;
        }

        @JavascriptInterface
        public boolean tv() {
            return ((UiModeManager) getSystemService(UI_MODE_SERVICE)).getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION
                    || getPackageManager().hasSystemFeature("android.software.leanback");
        }

        @JavascriptInterface
        public void tocar(String url, String h) {
            if (!url.startsWith("http://") && !url.startsWith("https://")) return;
            runOnUiThread(() -> {
                tocando = url;
                cabecalhos = ler(h);
                jaTocou = false;
                tentativas = 0;
                iniciar();
            });
        }

        @JavascriptInterface
        public void parar() {
            runOnUiThread(() -> {
                tocando = null;
                soltar();
            });
        }

        @JavascriptInterface
        public void area(float x, float y, float w, float h) {
            runOnUiThread(() -> {
                if (w < 1 || h < 1) return;
                FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Math.round(w), Math.round(h));
                p.leftMargin = Math.round(x);
                p.topMargin = Math.round(y);
                tela.setLayoutParams(p);
            });
        }

        @JavascriptInterface
        public void imersivo(boolean sim) {
            runOnUiThread(() -> Principal.this.imersivo(sim));
        }

        @JavascriptInterface
        public void deitar(boolean sim) {
            runOnUiThread(() -> setRequestedOrientation(sim ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED));
        }

        @JavascriptInterface
        public void testar(int id, String url, String h) {
            tarefas.execute(() -> {
                boolean ok;
                try {
                    String inicio = new String(baixar(url, ler(h), 64), StandardCharsets.UTF_8);
                    ok = inicio.contains("#EXTM3U") || url.endsWith(".ogg");
                } catch (IOException | RuntimeException e) {
                    ok = false;
                }
                boolean certo = ok;
                runOnUiThread(() -> avisar("aoTestar", id, certo));
            });
        }
    }
}
