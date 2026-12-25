package io.drewclark.ascendavoid;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/** Fullscreen, navigation and connection recovery shared by all Android targets. */
public abstract class GameActivity extends Activity {
    protected WebView game;
    private View connectionScreen;
    private boolean pageFailed;
    private OnBackInvokedCallback historyBack;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        game = new WebView(this);
        game.setBackgroundColor(getColor(R.color.arena_background));
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUseWideViewPort(true);
        game.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                pageFailed = false;
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                // A failed load can also commit Chromium's own error page.
                if (connectionScreen == null || pageFailed || !isGameUrl(Uri.parse(url))) return;
                game.setVisibility(View.VISIBLE);
                ((ViewGroup) connectionScreen.getParent()).removeView(connectionScreen);
                connectionScreen = null;
                game.requestFocus();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!request.isForMainFrame() || isGameUrl(uri)) return false;
                if ("https".equals(uri.getScheme()) && request.hasGesture()) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException ignored) {
                        // Devices without another browser stay in the game.
                    }
                }
                return true;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
                updateHistoryBack();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showConnectionError();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 500) showConnectionError();
            }
        });
        setContentView(game);
        enterImmersiveMode();
        startGame(state);
    }

    protected void startGame(Bundle state) {
        if (state == null || game.restoreState(state) == null) {
            Uri url = getIntent().getData();
            game.loadUrl(isGameUrl(url) ? url.toString() : getString(R.string.launchUrl));
        }
    }

    private void showConnectionError() {
        if (isFinishing() || isDestroyed()) return;
        pageFailed = true;
        // Hide the failed document from touch, accessibility and display until a new page commits.
        game.setVisibility(View.INVISIBLE);
        if (connectionScreen == null) {
            ViewGroup content = findViewById(android.R.id.content);
            connectionScreen = getLayoutInflater().inflate(R.layout.connection_screen, content, false);
            content.addView(connectionScreen);
        }
        Button retry = connectionScreen.findViewById(R.id.connection_retry);
        TextView hint = connectionScreen.findViewById(R.id.connection_hint);
        if (!retry.isEnabled()) hint.setText(R.string.connection_retry_failed);
        retry.setText(R.string.retry);
        retry.setEnabled(true);
        retry.setOnClickListener(button -> {
            retry.setEnabled(false);
            retry.setText(R.string.connection_pending);
            game.reload();
        });
    }

    protected final boolean isGameUrl(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme())) return false;
        String origin = "https://" + uri.getEncodedAuthority();
        if (origin.equals("https://" + getString(R.string.hostName))) return true;
        for (String trusted : getResources().getStringArray(R.array.additional_trusted_origins)) {
            if (trusted.equals(origin)) return true;
        }
        return false;
    }

    private void enterImmersiveMode() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsets.Type.systemBars());
            }
        } else {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) enterImmersiveMode();
    }

    private void updateHistoryBack() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (game.canGoBack() && historyBack == null) {
            historyBack = game::goBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, historyBack);
        } else if (!game.canGoBack() && historyBack != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(historyBack);
            historyBack = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (game.canGoBack()) game.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        game.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        game.onResume();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        // Never restore a cached browser error document after process recreation.
        if (connectionScreen == null) game.saveState(state);
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && historyBack != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(historyBack);
        }
        ((ViewGroup) game.getParent()).removeView(game);
        game.destroy();
        super.onDestroy();
    }
}
