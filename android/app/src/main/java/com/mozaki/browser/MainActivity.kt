package com.mozaki.browser

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.graphics.Bitmap
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.TextWatcher
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ListPopupWindow
import android.widget.ListView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

private const val NEW_TAB_URL = "file:///android_asset/newtab.html"

private class Tab(val id: Int, val webView: WebView, val chip: View) {
    var title: String = "Новая вкладка"
    var mixedContent: Boolean = false
    var certError: Boolean = false
}

private data class CookieEntry(val name: String, val value: String)

class MainActivity : AppCompatActivity() {

    private lateinit var tabStrip: LinearLayout
    private lateinit var webContainer: FrameLayout
    private lateinit var addressBar: EditText
    private lateinit var backBtn: ImageButton
    private lateinit var fwdBtn: ImageButton
    private lateinit var starBtn: ImageButton
    private lateinit var shieldBtn: ImageButton
    private lateinit var bookmarksStore: BookmarksStore

    private val tabs = mutableListOf<Tab>()
    private var activeTabId = -1
    private var nextTabId = 1

    private val suggestHandler = Handler(Looper.getMainLooper())
    private var suggestRunnable: Runnable? = null
    private lateinit var suggestPopup: ListPopupWindow
    private var suggestItems: List<String> = emptyList()

    @SuppressLint("SetTextI18n")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        bookmarksStore = BookmarksStore(this)

        CookieManager.getInstance().setAcceptCookie(true)

        tabStrip = findViewById(R.id.tabStrip)
        webContainer = findViewById(R.id.webContainer)
        addressBar = findViewById(R.id.addressBar)
        backBtn = findViewById(R.id.backBtn)
        fwdBtn = findViewById(R.id.fwdBtn)
        starBtn = findViewById(R.id.starBtn)
        shieldBtn = findViewById(R.id.shieldBtn)

        findViewById<ImageButton>(R.id.newTabBtn).setOnClickListener { openTab(NEW_TAB_URL) }
        backBtn.setOnClickListener { activeTab()?.webView?.let { if (it.canGoBack()) it.goBack() } }
        fwdBtn.setOnClickListener { activeTab()?.webView?.let { if (it.canGoForward()) it.goForward() } }
        findViewById<ImageButton>(R.id.reloadBtn).setOnClickListener { activeTab()?.webView?.reload() }
        starBtn.setOnClickListener { toggleBookmark() }
        findViewById<ImageButton>(R.id.bookmarksBtn).setOnClickListener { showBookmarks() }
        findViewById<ImageButton>(R.id.cookieBtn).setOnClickListener { showCookies() }
        shieldBtn.setOnClickListener { showSecurity() }

        setupAddressBar()
        setupSuggestPopup()

        openTab(NEW_TAB_URL)
    }

    private fun activeTab(): Tab? = tabs.find { it.id == activeTabId }

    private fun setupAddressBar() {
        addressBar.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                suggestPopup.dismiss()
                navigate(addressBar.text.toString())
                true
            } else {
                false
            }
        }

        addressBar.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                val query = s?.toString()?.trim().orEmpty()
                suggestRunnable?.let { suggestHandler.removeCallbacks(it) }
                if (query.isEmpty()) {
                    suggestPopup.dismiss()
                    return
                }
                val runnable = Runnable {
                    SuggestClient.fetch(query) { items ->
                        suggestItems = items
                        if (items.isEmpty() || !addressBar.hasFocus()) {
                            suggestPopup.dismiss()
                        } else {
                            suggestPopup.setAdapter(
                                ArrayAdapter(this@MainActivity, R.layout.item_suggestion, items)
                            )
                            suggestPopup.show()
                        }
                    }
                }
                suggestRunnable = runnable
                suggestHandler.postDelayed(runnable, 180)
            }
        })
    }

    private fun setupSuggestPopup() {
        suggestPopup = ListPopupWindow(this)
        suggestPopup.anchorView = addressBar
        suggestPopup.setBackgroundDrawable(getDrawable(R.drawable.bg_suggest_popup))
        suggestPopup.isModal = false
        suggestPopup.setOnItemClickListener { _, _, position, _ ->
            val value = suggestItems.getOrNull(position) ?: return@setOnItemClickListener
            suggestPopup.dismiss()
            navigate(value)
        }
    }

    private fun navigate(rawInput: String) {
        val input = rawInput.trim()
        if (input.isEmpty()) return
        val looksLikeUrl = input.matches(Regex("^[a-zA-Z]+://.*")) ||
            (input.contains('.') && !input.contains(' '))
        val target = when {
            input.matches(Regex("^[a-zA-Z]+://.*")) -> input
            looksLikeUrl -> "https://$input"
            else -> "https://www.google.com/search?q=" + java.net.URLEncoder.encode(input, "UTF-8")
        }
        activeTab()?.webView?.loadUrl(target)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openTab(url: String) {
        val id = nextTabId++
        val webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        val chip = LayoutInflater.from(this).inflate(R.layout.item_tab, tabStrip, false)
        val tab = Tab(id, webView, chip)

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                tab.mixedContent = false
                tab.certError = false
                if (id == activeTabId) updateNavState()
            }

            override fun onPageFinished(view: WebView, url: String?) {
                tab.title = view.title?.takeIf { it.isNotBlank() } ?: (url ?: "Новая вкладка")
                chip.findViewById<TextView>(R.id.tabTitle).text = tab.title
                if (id == activeTabId) {
                    updateAddressBar(url)
                    updateNavState()
                    updateStarState(url)
                    updateShieldIcon(tab)
                }
            }

            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                tab.certError = true
                if (id == activeTabId) updateShieldIcon(tab)
                handler.cancel()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (message.message().contains("Mixed Content")) {
                    tab.mixedContent = true
                    if (id == activeTabId) updateShieldIcon(tab)
                }
                return super.onConsoleMessage(message)
            }
        }

        chip.findViewById<TextView>(R.id.tabTitle).text = tab.title
        chip.setOnClickListener { switchTab(id) }
        chip.findViewById<ImageButton>(R.id.tabClose).setOnClickListener { closeTab(id) }

        tabs.add(tab)
        tabStrip.addView(chip)
        webContainer.addView(webView)
        webView.loadUrl(url)

        switchTab(id)
    }

    private fun switchTab(id: Int) {
        activeTabId = id
        tabs.forEach { tab ->
            val isActive = tab.id == id
            tab.webView.visibility = if (isActive) View.VISIBLE else View.GONE
            tab.chip.isSelected = isActive
        }
        val tab = activeTab() ?: return
        updateAddressBar(tab.webView.url)
        updateNavState()
        updateStarState(tab.webView.url)
        updateShieldIcon(tab)
    }

    private fun closeTab(id: Int) {
        val index = tabs.indexOfFirst { it.id == id }
        if (index == -1) return
        val tab = tabs.removeAt(index)
        tabStrip.removeView(tab.chip)
        webContainer.removeView(tab.webView)
        tab.webView.destroy()

        if (tabs.isEmpty()) {
            openTab(NEW_TAB_URL)
        } else if (activeTabId == id) {
            switchTab(tabs[minOf(index, tabs.size - 1)].id)
        }
    }

    private fun updateAddressBar(url: String?) {
        addressBar.setText(if (url == null || url == NEW_TAB_URL) "" else url)
    }

    private fun updateNavState() {
        val webView = activeTab()?.webView
        backBtn.isEnabled = webView?.canGoBack() == true
        fwdBtn.isEnabled = webView?.canGoForward() == true
        backBtn.alpha = if (backBtn.isEnabled) 1f else 0.4f
        fwdBtn.alpha = if (fwdBtn.isEnabled) 1f else 0.4f
    }

    private fun updateStarState(url: String?) {
        val active = url != null && bookmarksStore.contains(url)
        starBtn.setImageResource(if (active) R.drawable.ic_star_filled else R.drawable.ic_star_outline)
    }

    private fun toggleBookmark() {
        val tab = activeTab() ?: return
        val url = tab.webView.url ?: return
        if (url == NEW_TAB_URL) return
        if (bookmarksStore.contains(url)) {
            bookmarksStore.remove(url)
        } else {
            bookmarksStore.add(url, tab.title)
        }
        updateStarState(url)
    }

    private fun showBookmarks() {
        val listView = ListView(this)

        val dialog = AlertDialog.Builder(this)
            .setTitle(R.string.bookmarks)
            .setView(listView)
            .setNegativeButton("Закрыть", null)
            .create()

        fun render() {
            val current = bookmarksStore.list()
            if (current.isEmpty()) {
                listView.adapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, listOf(getString(R.string.no_bookmarks)))
                return
            }
            listView.adapter = object : ArrayAdapter<Bookmark>(this, R.layout.item_bookmark, current) {
                override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                    val view = convertView ?: LayoutInflater.from(context).inflate(R.layout.item_bookmark, parent, false)
                    val bookmark = current[position]
                    view.findViewById<TextView>(R.id.bookmarkTitle).text = bookmark.title
                    view.findViewById<TextView>(R.id.bookmarkUrl).text = bookmark.url
                    view.findViewById<ImageButton>(R.id.bookmarkDelete).setOnClickListener {
                        bookmarksStore.remove(bookmark.url)
                        updateStarState(activeTab()?.webView?.url)
                        render()
                    }
                    return view
                }
            }
            listView.setOnItemClickListener { _, _, position, _ ->
                dialog.dismiss()
                activeTab()?.webView?.loadUrl(current[position].url)
            }
        }
        render()
        dialog.show()
    }

    // ---- Cookies ----
    private fun parseCookies(url: String): List<CookieEntry> {
        val raw = CookieManager.getInstance().getCookie(url) ?: return emptyList()
        return raw.split(";")
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .map {
                val idx = it.indexOf('=')
                if (idx == -1) CookieEntry(it, "") else CookieEntry(it.substring(0, idx), it.substring(idx + 1))
            }
    }

    private fun showCookies() {
        val url = activeTab()?.webView?.url
        if (url == null || url == NEW_TAB_URL) {
            AlertDialog.Builder(this).setMessage("Нет открытого сайта").setPositiveButton("ОК", null).show()
            return
        }
        val listView = ListView(this)

        val dialog = AlertDialog.Builder(this)
            .setTitle("Cookies этого сайта")
            .setView(listView)
            .setNegativeButton("Очистить все") { _, _ ->
                parseCookies(url).forEach { cookie ->
                    CookieManager.getInstance().setCookie(url, "${cookie.name}=; Max-Age=0; Path=/")
                }
                CookieManager.getInstance().flush()
            }
            .setPositiveButton("Закрыть", null)
            .create()

        fun render() {
            val current = parseCookies(url)
            if (current.isEmpty()) {
                listView.adapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, listOf("Нет cookies для этого сайта"))
                return
            }
            listView.adapter = object : ArrayAdapter<CookieEntry>(this, R.layout.item_cookie, current) {
                override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                    val view = convertView ?: LayoutInflater.from(context).inflate(R.layout.item_cookie, parent, false)
                    val cookie = current[position]
                    view.findViewById<TextView>(R.id.cookieName).text = cookie.name
                    view.findViewById<TextView>(R.id.cookieValue).text = cookie.value
                    view.findViewById<ImageButton>(R.id.cookieDelete).setOnClickListener {
                        CookieManager.getInstance().setCookie(url, "${cookie.name}=; Max-Age=0; Path=/")
                        CookieManager.getInstance().flush()
                        render()
                    }
                    return view
                }
            }
        }
        render()
        dialog.show()
    }

    // ---- Безопасность ----
    private fun securityLevel(tab: Tab): String {
        val isHttps = tab.webView.url?.startsWith("https://") == true
        return when {
            tab.certError -> "bad"
            !isHttps -> "warn"
            tab.mixedContent -> "warn"
            else -> "good"
        }
    }

    private fun updateShieldIcon(tab: Tab) {
        val color = when (securityLevel(tab)) {
            "good" -> ContextCompat.getColor(this, R.color.success)
            "bad" -> ContextCompat.getColor(this, R.color.danger)
            else -> ContextCompat.getColor(this, R.color.warn)
        }
        shieldBtn.drawable?.mutate()?.setTint(color)
    }

    private fun showSecurity() {
        val tab = activeTab() ?: return
        val url = tab.webView.url
        val isHttps = url?.startsWith("https://") == true
        val issues = mutableListOf<String>()
        if (!isHttps) issues.add("Небезопасное соединение (HTTP)")
        if (tab.certError) issues.add("Ошибка сертификата сайта")
        if (tab.mixedContent) issues.add("На странице есть незащищённый контент (Mixed Content)")

        val message = buildString {
            append(if (isHttps) "Соединение зашифровано (HTTPS)" else "Соединение не зашифровано (HTTP)")
            if (issues.isEmpty()) {
                append("\n\nПроблем не обнаружено")
            } else {
                append("\n\n")
                append(issues.joinToString("\n") { "• $it" })
            }
        }

        AlertDialog.Builder(this)
            .setTitle("Анализ безопасности")
            .setMessage(message)
            .setPositiveButton("ОК", null)
            .show()
    }

    override fun onBackPressed() {
        val webView = activeTab()?.webView
        if (webView != null && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
