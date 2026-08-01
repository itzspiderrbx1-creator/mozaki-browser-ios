package com.mozaki.browser

import android.graphics.Color
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

// Реальная работа вкладок для мобильной сборки (Фаза 1): отдельный
// android.webkit.WebView поверх/под HTML-шапкой (аналог BrowserView в
// Electron-версии). MVP: одна активная вкладка, полноценный мультитаб —
// следующая итерация.

@CapacitorPlugin(name = "MozakiNative")
class MozakiNativePlugin : Plugin() {
    private var container: FrameLayout? = null
    private var webView: WebView? = null
    private var insetTop = 0
    private var tabId = 1
    private var currentTitle = "Новая вкладка"

    override fun load() {
        val act = activity ?: return
        act.runOnUiThread {
            val root = act.window.decorView.findViewById<ViewGroup>(android.R.id.content)
            val frame = FrameLayout(act)
            frame.setBackgroundColor(Color.WHITE)
            root.addView(frame, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ))
            container = frame
            createWebView()
        }
    }

    @Suppress("SetJavaScriptEnabled")
    private fun createWebView() {
        val act = activity ?: return
        val wv = WebView(act)
        wv.settings.javaScriptEnabled = true
        wv.settings.domStorageEnabled = true
        wv.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                emitNav(view)
            }
            override fun onPageFinished(view: WebView, url: String?) {
                currentTitle = view.title?.takeIf { it.isNotBlank() } ?: (url ?: "Новая вкладка")
                emitNav(view)
                emitTabsUpdate()
            }
        }
        container?.addView(wv, layoutParams())
        webView = wv
        emitTabsUpdate()
    }

    private fun layoutParams(): FrameLayout.LayoutParams {
        val lp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        )
        lp.topMargin = dpToPx(insetTop)
        return lp
    }

    private fun dpToPx(dp: Int): Int {
        val density = activity?.resources?.displayMetrics?.density ?: 1f
        return (dp * density).toInt()
    }

    private fun emitNav(view: WebView) {
        val data = JSObject()
        data.put("id", tabId)
        data.put("url", view.url ?: "")
        data.put("canGoBack", view.canGoBack())
        data.put("canGoForward", view.canGoForward())
        notifyListeners("nav:update", data)
    }

    private fun emitTabsUpdate() {
        val tabs = com.getcapacitor.JSArray()
        val tab = JSObject()
        tab.put("id", tabId)
        tab.put("title", currentTitle)
        tab.put("url", webView?.url ?: "")
        tab.put("active", true)
        tabs.put(tab)
        val data = JSObject()
        data.put("tabs", tabs)
        notifyListeners("tabs:update", data)
    }

    @PluginMethod
    fun setContentInset(call: PluginCall) {
        insetTop = call.getInt("top") ?: 0
        activity?.runOnUiThread {
            webView?.layoutParams = layoutParams()
        }
        call.resolve()
    }

    @PluginMethod
    fun tabsList(call: PluginCall) {
        val tabs = com.getcapacitor.JSArray()
        val tab = JSObject()
        tab.put("id", tabId)
        tab.put("title", currentTitle)
        tab.put("url", webView?.url ?: "")
        tab.put("active", true)
        tabs.put(tab)
        val ret = JSObject()
        ret.put("tabs", tabs)
        call.resolve(ret)
    }

    @PluginMethod
    fun navGo(call: PluginCall) {
        val raw = call.getString("url")?.trim() ?: return call.reject("no url")
        val hasScheme = Regex("^[a-zA-Z]+://.*").containsMatchIn(raw)
        val looksLikeUrl = hasScheme || (raw.contains(".") && !raw.contains(" "))
        val target = when {
            hasScheme -> raw
            looksLikeUrl -> "https://$raw"
            else -> "https://www.google.com/search?q=" + java.net.URLEncoder.encode(raw, "UTF-8")
        }
        activity?.runOnUiThread { webView?.loadUrl(target) }
        call.resolve()
    }

    @PluginMethod
    fun navBack(call: PluginCall) {
        activity?.runOnUiThread { if (webView?.canGoBack() == true) webView?.goBack() }
        call.resolve()
    }

    @PluginMethod
    fun navForward(call: PluginCall) {
        activity?.runOnUiThread { if (webView?.canGoForward() == true) webView?.goForward() }
        call.resolve()
    }

    @PluginMethod
    fun navReload(call: PluginCall) {
        activity?.runOnUiThread { webView?.reload() }
        call.resolve()
    }

    @PluginMethod
    fun tabsCreate(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun tabsSwitch(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun tabsClose(call: PluginCall) {
        call.resolve()
    }
}
