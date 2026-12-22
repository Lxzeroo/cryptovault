package io.github.lxzeroo.linkloom;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String DOMAIN = "linkloom-share.pages.dev";
    private static final String ORIGIN = "https://" + DOMAIN;
    private static final int PICK_FILE = 1;
    private static final int SAVE_FILE = 2;
    private static final int MAX_CHUNK_TEXT = 350_000;
    private static final long MAX_SAVE_BYTES = 100_000_000;
    private static final int PAGE_COLOR = 0xfff7f5ef;

    private final ExecutorService storage = Executors.newSingleThreadExecutor();
    private WebView webView;
    private ValueCallback<Uri[]> filePicker;
    private JavaScriptReplyProxy connectedPage;
    private String incomingText;
    private JavaScriptReplyProxy savePage;
    private int saveRequest;
    private boolean saving;
    // The storage worker owns these fields.
    private Uri destination;
    private OutputStream output;
    private long savedBytes;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout content = new FrameLayout(this);
        content.setBackgroundColor(PAGE_COLOR);
        getWindow().setBackgroundDrawable(new ColorDrawable(PAGE_COLOR));
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(content);
        content.requestApplyInsets();
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            TextView message = new TextView(this);
            message.setText("Update Android System WebView or Chrome, then reopen Linkloom.");
            message.setGravity(android.view.Gravity.CENTER);
            content.addView(message, new FrameLayout.LayoutParams(-1, -1));
            return;
        }

        webView = new WebView(this);
        webView.setBackgroundColor(PAGE_COLOR);
        content.addView(webView, new FrameLayout.LayoutParams(-1, -1));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);

        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .setDomain(DOMAIN)
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!isLocalOrigin(uri)) return null;
                if ("/".equals(uri.getEncodedPath())) uri = uri.buildUpon().path("/index.html").build();
                WebResourceResponse served = assets.shouldInterceptRequest(uri);
                // Keep the native bridge available exclusively to the packaged site.
                return served != null ? served
                        : new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                                Collections.emptyMap(), null);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return !request.isForMainFrame() || !isLocalOrigin(uri)
                        || !"/".equals(uri.getEncodedPath());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams parameters) {
                if (filePicker != null) filePicker.onReceiveValue(null);
                filePicker = callback;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*");
                try {
                    startActivityForResult(picker, PICK_FILE);
                } catch (RuntimeException error) {
                    filePicker = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        WebViewCompat.addWebMessageListener(webView, "LinkloomAndroid", Collections.singleton(ORIGIN),
                (view, message, origin, isMainFrame, reply) -> {
                    if (isMainFrame) handleMessage(message.getData(), reply);
                });
        acceptSharedText(getIntent());
        webView.loadUrl(ORIGIN + "/");
    }

    private static boolean isLocalOrigin(Uri uri) {
        return "https".equals(uri.getScheme()) && DOMAIN.equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        acceptSharedText(intent);
    }

    private void acceptSharedText(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(Intent.EXTRA_TEXT);
        if (text == null || text.length() > 16_384) return;
        incomingText = text.toString();
        deliverIncoming();
    }

    private void deliverIncoming() {
        if (connectedPage == null || incomingText == null) return;
        connectedPage.postMessage("{\"incoming\":" + JSONObject.quote(incomingText) + "}");
        incomingText = null;
    }

    private void handleMessage(String text, JavaScriptReplyProxy page) {
        if (text == null || text.length() > MAX_CHUNK_TEXT + 100) return;
        int id = 0;
        try {
            JSONObject request = new JSONObject(text);
            id = request.getInt("id");
            switch (request.getString("action")) {
                case "ready" -> {
                    connectedPage = page;
                    respond(page, id, true);
                    deliverIncoming();
                }
                case "copy" -> {
                    ClipData clip = ClipData.newPlainText("Linkloom", request.getString("text"));
                    if (Build.VERSION.SDK_INT >= 33) {
                        PersistableBundle extras = new PersistableBundle();
                        extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
                        clip.getDescription().setExtras(extras);
                    }
                    getSystemService(ClipboardManager.class).setPrimaryClip(clip);
                    respond(page, id, true);
                }
                case "share" -> {
                    Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(Intent.EXTRA_TEXT, request.getString("text"));
                    startActivity(Intent.createChooser(share, "Share Linkloom link"));
                    respond(page, id, true);
                }
                case "report" -> {
                    String shareId = request.getString("shareId");
                    if (!shareId.matches("(?:[A-Za-z0-9_-]{16}|[A-Za-z0-9_-]{32})")) {
                        throw new IllegalArgumentException();
                    }
                    String body = "Share ID: " + shareId
                            + "\n\nDescribe the problem. Keep files, full links, and passphrases out of this message.\n";
                    Uri mail = Uri.parse("mailto:affanimtiyaz2312@gmail.com?subject="
                            + Uri.encode("Linkloom share report") + "&body=" + Uri.encode(body));
                    startActivity(new Intent(Intent.ACTION_SENDTO, mail));
                    respond(page, id, true);
                }
                case "open" -> {
                    Uri uri = Uri.parse(request.getString("url"));
                    String host = uri.getHost();
                    if (!"https".equals(uri.getScheme()) || (!DOMAIN.equals(host)
                            && !"cryptovault-navy.vercel.app".equals(host) && !"github.com".equals(host))) {
                        throw new IllegalArgumentException();
                    }
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    respond(page, id, true);
                }
                case "chooseSave" -> chooseSave(request.getString("name"), page, id);
                case "write" -> write(request.getString("data"), page, id);
                case "finishSave" -> endSave(page, id, true);
                case "abortSave" -> endSave(page, id, false);
                default -> reject(page, id, "This action is unavailable.");
            }
        } catch (JSONException | RuntimeException error) {
            reject(page, id, "Android could not complete this action.");
        }
    }

    private void chooseSave(String name, JavaScriptReplyProxy page, int id) {
        if (saving || savePage != null) {
            reject(page, id, "Finish the current save first.");
            return;
        }
        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/octet-stream")
                .putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(save, SAVE_FILE);
        savePage = page;
        saveRequest = id;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (requestCode == PICK_FILE && filePicker != null) {
            ValueCallback<Uri[]> callback = filePicker;
            filePicker = null;
            callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
        }
        if (requestCode == SAVE_FILE && savePage != null) {
            JavaScriptReplyProxy page = savePage;
            int id = saveRequest;
            savePage = null;
            if (uri == null) {
                respond(page, id, false);
                return;
            }
            saving = true;
            Uri selected = uri;
            storage.execute(() -> {
                destination = selected;
                try {
                    output = getContentResolver().openOutputStream(selected, "w");
                    if (output == null) throw new IOException();
                    runOnUiThread(() -> respond(page, id, true));
                } catch (IOException | RuntimeException error) {
                    discardSave();
                    runOnUiThread(() -> {
                        saving = false;
                        reject(page, id, "Linkloom could not open the selected location.");
                    });
                }
            });
        }
    }

    private void write(String data, JavaScriptReplyProxy page, int id) {
        if (!saving || data.length() > MAX_CHUNK_TEXT) {
            reject(page, id, "The save is no longer available.");
            return;
        }
        storage.execute(() -> {
            try {
                byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
                if (output == null || savedBytes + bytes.length > MAX_SAVE_BYTES) throw new IOException();
                output.write(bytes);
                savedBytes += bytes.length;
                runOnUiThread(() -> respond(page, id, true));
            } catch (IOException | RuntimeException error) {
                discardSave();
                runOnUiThread(() -> reject(page, id, "Couldn’t write the file. Choose a location with enough space."));
            }
        });
    }

    private void endSave(JavaScriptReplyProxy page, int id, boolean keep) {
        storage.execute(() -> {
            boolean completed = false;
            if (keep && output != null) {
                try {
                    output.close();
                    output = null;
                    destination = null;
                    savedBytes = 0;
                    completed = true;
                } catch (IOException | RuntimeException error) {
                    discardSave();
                }
            } else {
                discardSave();
            }
            boolean success = completed || !keep;
            runOnUiThread(() -> {
                saving = false;
                if (success) respond(page, id, true);
                else reject(page, id, "Android could not finish saving the file.");
            });
        });
    }

    private void discardSave() {
        if (output != null) {
            try { output.close(); } catch (IOException | RuntimeException ignored) {}
            output = null;
        }
        if (destination != null) {
            try { DocumentsContract.deleteDocument(getContentResolver(), destination); }
            catch (IOException | RuntimeException ignored) {}
            destination = null;
        }
        savedBytes = 0;
    }

    private void respond(JavaScriptReplyProxy page, int id, boolean value) {
        if (!isDestroyed()) page.postMessage("{\"id\":" + id + ",\"value\":" + value + "}");
    }

    private void reject(JavaScriptReplyProxy page, int id, String message) {
        if (!isDestroyed()) page.postMessage("{\"id\":" + id + ",\"error\":" + JSONObject.quote(message) + "}");
    }

    @Override
    protected void onDestroy() {
        if (filePicker != null) filePicker.onReceiveValue(null);
        storage.execute(this::discardSave);
        storage.shutdown();
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
