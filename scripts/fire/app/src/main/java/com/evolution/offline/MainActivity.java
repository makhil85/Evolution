package com.evolution.offline;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayInputStream;
import java.net.URLConnection;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView game;

    private WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(new byte[0]));
    }

    private WebResourceResponse local(WebResourceRequest request) {
        android.net.Uri uri = request.getUrl();
        if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost())) return blocked();
        if (!"GET".equals(request.getMethod())) return blocked();
        String name = uri.getPath();
        if (name == null || name.equals("/")) name = "/index.html";
        if (name.indexOf('\\') >= 0 || name.indexOf('\0') >= 0) return blocked();
        for (String segment : name.split("/")) if (segment.equals("..")) return blocked();
        try {
            InputStream content = getAssets().open("www" + name);
            String mime = URLConnection.guessContentTypeFromName(name);
            if (name.endsWith(".js")) mime = "text/javascript";
            else if (name.endsWith(".css")) mime = "text/css";
            else if (name.endsWith(".gltf")) mime = "model/gltf+json";
            else if (name.endsWith(".glb")) mime = "model/gltf-binary";
            else if (name.endsWith(".webmanifest")) mime = "application/manifest+json";
            if (mime == null) mime = "application/octet-stream";
            return new WebResourceResponse(mime, null, 200, "OK",
                Collections.singletonMap("Cache-Control", "no-store"), content);
        } catch (IOException e) {
            return blocked();
        }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        game = new WebView(this);
        setContentView(game);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        game.setWebChromeClient(new WebChromeClient());
        game.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return local(request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());
            }
        });
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return local(request);
            }
        });
        game.loadUrl("https://" + HOST + "/index.html");
    }

    @Override public void onBackPressed() {
        if (game.canGoBack()) game.goBack();
        else super.onBackPressed();
    }
    @Override protected void onPause() { game.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); game.onResume(); }
    @Override protected void onDestroy() { game.destroy(); super.onDestroy(); }
}
