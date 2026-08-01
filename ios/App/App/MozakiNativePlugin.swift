import Capacitor
import WebKit

// Реальная работа вкладок для мобильной сборки (Фаза 1): отдельный
// WKWebView поверх/под HTML-шапкой (аналог BrowserView в Electron-версии).
// MVP: одна активная вкладка, полноценный мультитаб — следующая итерация.

@objc(MozakiNativePlugin)
public class MozakiNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MozakiNativePlugin"
    public let jsName = "MozakiNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "tabsCreate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tabsList", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tabsSwitch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tabsClose", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "navGo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "navBack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "navForward", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "navReload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setContentInset", returnType: CAPPluginReturnPromise)
    ]

    private var webView: WKWebView?
    private var insetTop: CGFloat = 0
    private let tabId = 1
    private var currentTitle = "Новая вкладка"

    override public func load() {
        DispatchQueue.main.async {
            guard let rootView = self.bridge?.viewController?.view else { return }
            let wv = WKWebView(frame: .zero)
            wv.navigationDelegate = self
            wv.allowsBackForwardNavigationGestures = true
            rootView.addSubview(wv)
            self.webView = wv
            self.layoutWebView()
        }
    }

    private func layoutWebView() {
        guard let rootView = self.bridge?.viewController?.view, let wv = webView else { return }
        wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        wv.frame = CGRect(
            x: 0,
            y: insetTop,
            width: rootView.bounds.width,
            height: max(0, rootView.bounds.height - insetTop)
        )
    }

    private func tabDict() -> [String: Any] {
        return [
            "id": tabId,
            "title": currentTitle,
            "url": webView?.url?.absoluteString ?? "",
            "active": true
        ]
    }

    private func emitNav() {
        guard let wv = webView else { return }
        notifyListeners("nav:update", data: [
            "id": tabId,
            "url": wv.url?.absoluteString ?? "",
            "canGoBack": wv.canGoBack,
            "canGoForward": wv.canGoForward
        ])
    }

    @objc func setContentInset(_ call: CAPPluginCall) {
        insetTop = CGFloat(call.getInt("top") ?? 0)
        DispatchQueue.main.async { self.layoutWebView() }
        call.resolve()
    }

    @objc func tabsList(_ call: CAPPluginCall) {
        call.resolve(["tabs": [tabDict()]])
    }

    @objc func navGo(_ call: CAPPluginCall) {
        guard let raw = call.getString("url")?.trimmingCharacters(in: .whitespaces), !raw.isEmpty else {
            call.reject("no url")
            return
        }
        let hasScheme = raw.range(of: "^[a-zA-Z]+://", options: .regularExpression) != nil
        let looksLikeUrl = hasScheme || (raw.contains(".") && !raw.contains(" "))
        var target = raw
        if !hasScheme {
            if looksLikeUrl {
                target = "https://" + raw
            } else {
                let encoded = raw.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? raw
                target = "https://www.google.com/search?q=" + encoded
            }
        }
        DispatchQueue.main.async {
            if let url = URL(string: target) {
                self.webView?.load(URLRequest(url: url))
            }
        }
        call.resolve()
    }

    @objc func navBack(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.webView?.canGoBack == true { self.webView?.goBack() }
        }
        call.resolve()
    }

    @objc func navForward(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.webView?.canGoForward == true { self.webView?.goForward() }
        }
        call.resolve()
    }

    @objc func navReload(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.webView?.reload() }
        call.resolve()
    }

    @objc func tabsCreate(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func tabsSwitch(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func tabsClose(_ call: CAPPluginCall) {
        call.resolve()
    }
}

extension MozakiNativePlugin: WKNavigationDelegate {
    public func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        emitNav()
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.evaluateJavaScript("document.title") { result, _ in
            if let title = result as? String, !title.isEmpty {
                self.currentTitle = title
            } else {
                self.currentTitle = webView.url?.absoluteString ?? "Новая вкладка"
            }
            self.emitNav()
            self.notifyListeners("tabs:update", data: ["tabs": [self.tabDict()]])
        }
    }
}
