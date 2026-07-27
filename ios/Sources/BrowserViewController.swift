import UIKit
import WebKit
import Security

private let newTabHTML = """
<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Mozaki</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, sans-serif;
    background: #ffffff;
    color: #202124;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100vh;
  }
  .wrap { width: 100%; max-width: 560px; padding: 0 24px; text-align: center; }
  .logo { font-size: 40px; font-weight: 700; letter-spacing: -0.5px; margin-bottom: 24px; }
  .logo .dot { color: #0078d4; }
  .hint { margin-top: 16px; color: #5f6368; font-size: 12px; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="logo">Mozaki<span class="dot">.</span></div>
    <div class="hint">Введите запрос в адресной строке выше</div>
  </div>
</body>
</html>
"""
private let newTabURL = "about:blank"

private final class Tab {
    let id = UUID()
    let webView: WKWebView
    let chip = UIView()
    let titleLabel = UILabel()
    var title: String = "Новая вкладка"
    var mixedContent = false
    var certError = false

    init(webView: WKWebView) {
        self.webView = webView
    }
}

final class BrowserViewController: UIViewController {

    private var tabs: [Tab] = []
    private var activeTab: Tab?

    private let tabScroll = UIScrollView()
    private let tabStrip = UIStackView()
    private let newTabButton = UIButton(type: .system)

    private let backButton = UIButton(type: .system)
    private let forwardButton = UIButton(type: .system)
    private let reloadButton = UIButton(type: .system)
    private let addressBar = UITextField()
    private let shieldButton = UIButton(type: .system)
    private let starButton = UIButton(type: .system)
    private let bookmarksButton = UIButton(type: .system)
    private let cookiesButton = UIButton(type: .system)
    private let proxyButton = UIButton(type: .system)

    private let webContainer = UIView()
    private let suggestTable = UITableView()
    private var suggestItems: [String] = []
    private var suggestHeightConstraint: NSLayoutConstraint!
    private var suggestWorkItem: DispatchWorkItem?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        setupUI()
        ProxyManager.applyIfAvailable()
        openTab(url: newTabURL)
    }

    // MARK: - UI setup

    private func setupUI() {
        let tabBarContainer = UIView()
        tabBarContainer.backgroundColor = UIColor(red: 0.87, green: 0.88, blue: 0.9, alpha: 1)

        tabScroll.showsHorizontalScrollIndicator = false
        tabStrip.axis = .horizontal
        tabStrip.spacing = 4
        tabStrip.alignment = .fill

        newTabButton.setTitle("+", for: .normal)
        newTabButton.titleLabel?.font = .systemFont(ofSize: 22, weight: .medium)
        newTabButton.addTarget(self, action: #selector(onNewTab), for: .touchUpInside)

        let toolbar = UIView()
        toolbar.backgroundColor = .white

        configureIconButton(backButton, systemName: "chevron.left", action: #selector(onBack))
        configureIconButton(forwardButton, systemName: "chevron.right", action: #selector(onForward))
        configureIconButton(reloadButton, systemName: "arrow.clockwise", action: #selector(onReload))
        configureIconButton(shieldButton, systemName: "checkmark.shield", action: #selector(onShowSecurity))

        addressBar.placeholder = "Введите адрес или поисковый запрос"
        addressBar.borderStyle = .roundedRect
        addressBar.autocapitalizationType = .none
        addressBar.autocorrectionType = .no
        addressBar.keyboardType = .webSearch
        addressBar.returnKeyType = .go
        addressBar.clearButtonMode = .whileEditing
        addressBar.delegate = self
        addressBar.addTarget(self, action: #selector(onAddressChanged), for: .editingChanged)

        let toolbar2 = UIView()
        toolbar2.backgroundColor = .white
        configureIconButton(starButton, systemName: "star", action: #selector(onToggleBookmark))
        configureIconButton(bookmarksButton, systemName: "book", action: #selector(onShowBookmarks))
        configureIconButton(cookiesButton, systemName: "circle.grid.2x2", action: #selector(onShowCookies))
        configureIconButton(proxyButton, systemName: "network", action: #selector(onShowProxySettings))
        updateProxyButtonTint()

        webContainer.backgroundColor = .white

        suggestTable.dataSource = self
        suggestTable.delegate = self
        suggestTable.isHidden = true
        suggestTable.layer.borderColor = UIColor.systemGray4.cgColor
        suggestTable.layer.borderWidth = 1
        suggestTable.layer.cornerRadius = 10
        suggestTable.backgroundColor = .white

        [tabBarContainer, toolbar, toolbar2, webContainer, suggestTable].forEach {
            $0.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview($0)
        }
        tabBarContainer.addSubview(tabScroll)
        tabBarContainer.addSubview(newTabButton)
        tabScroll.addSubview(tabStrip)
        toolbar.addSubview(backButton)
        toolbar.addSubview(forwardButton)
        toolbar.addSubview(reloadButton)
        toolbar.addSubview(addressBar)
        toolbar.addSubview(shieldButton)
        toolbar2.addSubview(starButton)
        toolbar2.addSubview(bookmarksButton)
        toolbar2.addSubview(cookiesButton)
        toolbar2.addSubview(proxyButton)

        [tabScroll, newTabButton, tabStrip, backButton, forwardButton, reloadButton, addressBar, shieldButton,
         starButton, bookmarksButton, cookiesButton, proxyButton].forEach { $0.translatesAutoresizingMaskIntoConstraints = false }

        let guide = view.safeAreaLayoutGuide
        suggestHeightConstraint = suggestTable.heightAnchor.constraint(equalToConstant: 0)

        NSLayoutConstraint.activate([
            tabBarContainer.topAnchor.constraint(equalTo: guide.topAnchor),
            tabBarContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            tabBarContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            tabBarContainer.heightAnchor.constraint(equalToConstant: 40),

            newTabButton.trailingAnchor.constraint(equalTo: tabBarContainer.trailingAnchor, constant: -8),
            newTabButton.centerYAnchor.constraint(equalTo: tabBarContainer.centerYAnchor),
            newTabButton.widthAnchor.constraint(equalToConstant: 32),

            tabScroll.leadingAnchor.constraint(equalTo: tabBarContainer.leadingAnchor, constant: 6),
            tabScroll.trailingAnchor.constraint(equalTo: newTabButton.leadingAnchor, constant: -4),
            tabScroll.topAnchor.constraint(equalTo: tabBarContainer.topAnchor, constant: 4),
            tabScroll.bottomAnchor.constraint(equalTo: tabBarContainer.bottomAnchor),

            tabStrip.leadingAnchor.constraint(equalTo: tabScroll.leadingAnchor),
            tabStrip.trailingAnchor.constraint(equalTo: tabScroll.trailingAnchor),
            tabStrip.topAnchor.constraint(equalTo: tabScroll.topAnchor),
            tabStrip.bottomAnchor.constraint(equalTo: tabScroll.bottomAnchor),
            tabStrip.heightAnchor.constraint(equalTo: tabScroll.heightAnchor),

            toolbar.topAnchor.constraint(equalTo: tabBarContainer.bottomAnchor),
            toolbar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            toolbar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            toolbar.heightAnchor.constraint(equalToConstant: 44),

            backButton.leadingAnchor.constraint(equalTo: toolbar.leadingAnchor, constant: 4),
            backButton.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
            backButton.widthAnchor.constraint(equalToConstant: 32),

            forwardButton.leadingAnchor.constraint(equalTo: backButton.trailingAnchor),
            forwardButton.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
            forwardButton.widthAnchor.constraint(equalToConstant: 32),

            reloadButton.leadingAnchor.constraint(equalTo: forwardButton.trailingAnchor),
            reloadButton.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
            reloadButton.widthAnchor.constraint(equalToConstant: 32),

            addressBar.leadingAnchor.constraint(equalTo: reloadButton.trailingAnchor, constant: 6),
            addressBar.trailingAnchor.constraint(equalTo: shieldButton.leadingAnchor, constant: -6),
            addressBar.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
            addressBar.heightAnchor.constraint(equalToConstant: 34),

            shieldButton.trailingAnchor.constraint(equalTo: toolbar.trailingAnchor, constant: -6),
            shieldButton.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
            shieldButton.widthAnchor.constraint(equalToConstant: 32),

            suggestTable.topAnchor.constraint(equalTo: toolbar.bottomAnchor, constant: 2),
            suggestTable.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 8),
            suggestTable.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -8),
            suggestHeightConstraint,

            toolbar2.topAnchor.constraint(equalTo: toolbar.bottomAnchor),
            toolbar2.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            toolbar2.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            toolbar2.heightAnchor.constraint(equalToConstant: 38),

            proxyButton.trailingAnchor.constraint(equalTo: toolbar2.trailingAnchor, constant: -6),
            proxyButton.centerYAnchor.constraint(equalTo: toolbar2.centerYAnchor),
            proxyButton.widthAnchor.constraint(equalToConstant: 32),

            cookiesButton.trailingAnchor.constraint(equalTo: proxyButton.leadingAnchor, constant: -2),
            cookiesButton.centerYAnchor.constraint(equalTo: toolbar2.centerYAnchor),
            cookiesButton.widthAnchor.constraint(equalToConstant: 32),

            bookmarksButton.trailingAnchor.constraint(equalTo: cookiesButton.leadingAnchor, constant: -2),
            bookmarksButton.centerYAnchor.constraint(equalTo: toolbar2.centerYAnchor),
            bookmarksButton.widthAnchor.constraint(equalToConstant: 32),

            starButton.trailingAnchor.constraint(equalTo: bookmarksButton.leadingAnchor, constant: -2),
            starButton.centerYAnchor.constraint(equalTo: toolbar2.centerYAnchor),
            starButton.widthAnchor.constraint(equalToConstant: 32),

            webContainer.topAnchor.constraint(equalTo: toolbar2.bottomAnchor),
            webContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
    }

    private func configureIconButton(_ button: UIButton, systemName: String, action: Selector) {
        button.setImage(UIImage(systemName: systemName), for: .normal)
        button.tintColor = UIColor.darkGray
        button.addTarget(self, action: action, for: .touchUpInside)
    }

    // MARK: - Tabs

    @objc private func onNewTab() {
        openTab(url: newTabURL)
    }

    private func openTab(url: String) {
        let config = WKWebViewConfiguration()
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = true

        let tab = Tab(webView: webView)
        buildChip(for: tab)

        tabs.append(tab)
        tabStrip.addArrangedSubview(tab.chip)
        webContainer.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: webContainer.topAnchor),
            webView.leadingAnchor.constraint(equalTo: webContainer.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: webContainer.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: webContainer.bottomAnchor)
        ])

        if url == newTabURL {
            webView.loadHTMLString(newTabHTML, baseURL: nil)
        } else if let u = URL(string: url) {
            webView.load(URLRequest(url: u))
        }

        switchTab(tab)
    }

    private func buildChip(for tab: Tab) {
        tab.chip.backgroundColor = .white
        tab.chip.layer.cornerRadius = 6
        tab.chip.widthAnchor.constraint(greaterThanOrEqualToConstant: 110).isActive = true
        tab.chip.widthAnchor.constraint(lessThanOrEqualToConstant: 180).isActive = true

        tab.titleLabel.text = tab.title
        tab.titleLabel.font = .systemFont(ofSize: 12)
        tab.titleLabel.textColor = .darkGray
        tab.titleLabel.translatesAutoresizingMaskIntoConstraints = false

        let closeBtn = UIButton(type: .system)
        closeBtn.setImage(UIImage(systemName: "xmark"), for: .normal)
        closeBtn.tintColor = .gray
        closeBtn.translatesAutoresizingMaskIntoConstraints = false
        closeBtn.addAction(UIAction { [weak self] _ in self?.closeTab(tab) }, for: .touchUpInside)

        tab.chip.addSubview(tab.titleLabel)
        tab.chip.addSubview(closeBtn)
        NSLayoutConstraint.activate([
            tab.titleLabel.leadingAnchor.constraint(equalTo: tab.chip.leadingAnchor, constant: 8),
            tab.titleLabel.centerYAnchor.constraint(equalTo: tab.chip.centerYAnchor),
            tab.titleLabel.trailingAnchor.constraint(lessThanOrEqualTo: closeBtn.leadingAnchor, constant: -4),

            closeBtn.trailingAnchor.constraint(equalTo: tab.chip.trailingAnchor, constant: -4),
            closeBtn.centerYAnchor.constraint(equalTo: tab.chip.centerYAnchor),
            closeBtn.widthAnchor.constraint(equalToConstant: 18),
            closeBtn.heightAnchor.constraint(equalToConstant: 18)
        ])

        let tap = UITapGestureRecognizer(target: self, action: #selector(onTapChip(_:)))
        tab.chip.addGestureRecognizer(tap)
        tab.chip.isUserInteractionEnabled = true
        objc_setAssociatedObject(tab.chip, &tabAssocKey, tab, .OBJC_ASSOCIATION_RETAIN)
    }

    @objc private func onTapChip(_ gesture: UITapGestureRecognizer) {
        guard let chip = gesture.view,
              let tab = objc_getAssociatedObject(chip, &tabAssocKey) as? Tab else { return }
        switchTab(tab)
    }

    private func switchTab(_ tab: Tab) {
        activeTab = tab
        tabs.forEach {
            $0.webView.isHidden = ($0.id != tab.id)
            $0.chip.backgroundColor = ($0.id == tab.id) ? .white : UIColor(white: 0.92, alpha: 1)
        }
        updateAddressBar()
        updateNavButtons()
        updateStarButton()
        updateShieldButton()
    }

    private func closeTab(_ tab: Tab) {
        guard let index = tabs.firstIndex(where: { $0.id == tab.id }) else { return }
        tabs.remove(at: index)
        tab.chip.removeFromSuperview()
        tab.webView.removeFromSuperview()

        if tabs.isEmpty {
            openTab(url: newTabURL)
        } else if activeTab?.id == tab.id {
            switchTab(tabs[min(index, tabs.count - 1)])
        }
    }

    // MARK: - Navigation

    @objc private func onBack() { activeTab?.webView.goBack() }
    @objc private func onForward() { activeTab?.webView.goForward() }
    @objc private func onReload() { activeTab?.webView.reload() }

    private func navigate(_ raw: String) {
        let input = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !input.isEmpty, let tab = activeTab else { return }

        let hasScheme = input.range(of: "^[a-zA-Z]+://", options: .regularExpression) != nil
        let looksLikeUrl = hasScheme || (input.contains(".") && !input.contains(" "))

        var target: String
        if hasScheme {
            target = input
        } else if looksLikeUrl {
            target = "https://" + input
        } else {
            let encoded = input.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? input
            target = "https://www.google.com/search?q=" + encoded
        }

        if let url = URL(string: target) {
            tab.webView.load(URLRequest(url: url))
        }
    }

    private func updateAddressBar() {
        guard let tab = activeTab else { return }
        let urlString = tab.webView.url?.absoluteString
        addressBar.text = (urlString == nil || urlString == newTabURL) ? "" : urlString
    }

    private func updateNavButtons() {
        backButton.isEnabled = activeTab?.webView.canGoBack ?? false
        forwardButton.isEnabled = activeTab?.webView.canGoForward ?? false
        backButton.alpha = backButton.isEnabled ? 1 : 0.4
        forwardButton.alpha = forwardButton.isEnabled ? 1 : 0.4
    }

    // MARK: - Bookmarks

    private func updateStarButton() {
        guard let url = activeTab?.webView.url?.absoluteString else {
            starButton.setImage(UIImage(systemName: "star"), for: .normal)
            return
        }
        let active = BookmarksStore.shared.contains(url)
        starButton.setImage(UIImage(systemName: active ? "star.fill" : "star"), for: .normal)
        starButton.tintColor = active ? .systemYellow : .darkGray
    }

    @objc private func onToggleBookmark() {
        guard let tab = activeTab, let url = tab.webView.url?.absoluteString, url != newTabURL else { return }
        if BookmarksStore.shared.contains(url) {
            BookmarksStore.shared.remove(url: url)
        } else {
            BookmarksStore.shared.add(url: url, title: tab.title)
        }
        updateStarButton()
    }

    @objc private func onShowBookmarks() {
        let items = BookmarksStore.shared.list()
        let alert = UIAlertController(title: "Избранное", message: items.isEmpty ? "Пока нет избранных страниц" : nil, preferredStyle: .actionSheet)
        for bookmark in items {
            alert.addAction(UIAlertAction(title: bookmark.title, style: .default) { [weak self] _ in
                self?.navigate(bookmark.url)
            })
        }
        alert.addAction(UIAlertAction(title: "Закрыть", style: .cancel))
        if let popover = alert.popoverPresentationController {
            popover.sourceView = bookmarksButton
        }
        present(alert, animated: true)
    }

    // MARK: - Cookies

    @objc private func onShowCookies() {
        guard let urlHost = activeTab?.webView.url?.host else {
            let alert = UIAlertController(title: "Cookies", message: "Нет открытого сайта", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "ОК", style: .default))
            present(alert, animated: true)
            return
        }
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { [weak self] cookies in
            guard let self = self else { return }
            let matching = cookies.filter { urlHost.hasSuffix($0.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))) }
            let message = matching.isEmpty
                ? "Нет cookies для этого сайта"
                : matching.map { "\($0.name) = \($0.value)" }.joined(separator: "\n")
            let alert = UIAlertController(title: "Cookies этого сайта", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Очистить все", style: .destructive) { _ in
                matching.forEach { WKWebsiteDataStore.default().httpCookieStore.delete($0) }
            })
            alert.addAction(UIAlertAction(title: "Закрыть", style: .cancel))
            self.present(alert, animated: true)
        }
    }

    // MARK: - Proxy

    private func updateProxyButtonTint() {
        let settings = ProxyManager.load()
        proxyButton.tintColor = settings.enabled ? .systemBlue : .darkGray
    }

    @objc private func onShowProxySettings() {
        guard #available(iOS 17.0, *) else {
            let alert = UIAlertController(
                title: "Недоступно",
                message: "Встроенный прокси требует iOS 17 или новее.",
                preferredStyle: .alert
            )
            alert.addAction(UIAlertAction(title: "ОК", style: .default))
            present(alert, animated: true)
            return
        }

        let current = ProxyManager.load()
        let alert = UIAlertController(
            title: "Прокси",
            message: "Весь трафик браузера будет идти через указанный SOCKS5/HTTP-прокси.",
            preferredStyle: .alert
        )

        alert.addTextField { field in
            field.placeholder = "Хост (например 1.2.3.4)"
            field.text = current.host
            field.keyboardType = .URL
            field.autocapitalizationType = .none
        }
        alert.addTextField { field in
            field.placeholder = "Порт (например 1080)"
            field.text = current.port > 0 ? String(current.port) : ""
            field.keyboardType = .numberPad
        }
        alert.addTextField { field in
            field.placeholder = "Логин (необязательно)"
            field.text = current.username
            field.autocapitalizationType = .none
        }
        alert.addTextField { field in
            field.placeholder = "Пароль (необязательно)"
            field.text = current.password
            field.isSecureTextEntry = true
        }

        alert.addAction(UIAlertAction(title: "Включить (SOCKS5)", style: .default) { [weak self, weak alert] _ in
            self?.saveProxyFromAlert(alert, type: .socks5)
        })
        alert.addAction(UIAlertAction(title: "Включить (HTTP)", style: .default) { [weak self, weak alert] _ in
            self?.saveProxyFromAlert(alert, type: .http)
        })
        alert.addAction(UIAlertAction(title: "Выключить", style: .destructive) { [weak self] _ in
            var settings = ProxyManager.load()
            settings.enabled = false
            ProxyManager.save(settings)
            ProxyManager.applyIfAvailable()
            self?.updateProxyButtonTint()
        })
        alert.addAction(UIAlertAction(title: "Отмена", style: .cancel))

        present(alert, animated: true)
    }

    @available(iOS 17.0, *)
    private func saveProxyFromAlert(_ alert: UIAlertController?, type: ProxyType) {
        guard let fields = alert?.textFields, fields.count == 4 else { return }
        let host = fields[0].text?.trimmingCharacters(in: .whitespaces) ?? ""
        let port = Int(fields[1].text?.trimmingCharacters(in: .whitespaces) ?? "") ?? 0
        let username = fields[2].text ?? ""
        let password = fields[3].text ?? ""

        guard !host.isEmpty, port > 0 else {
            let errorAlert = UIAlertController(title: "Ошибка", message: "Укажи хост и порт", preferredStyle: .alert)
            errorAlert.addAction(UIAlertAction(title: "ОК", style: .default))
            present(errorAlert, animated: true)
            return
        }

        let settings = ProxySettings(enabled: true, type: type, host: host, port: port, username: username, password: password)
        ProxyManager.save(settings)
        ProxyManager.apply()
        updateProxyButtonTint()
    }

    // MARK: - Security

    private func securityLevel(for tab: Tab) -> String {
        let isHttps = tab.webView.url?.scheme == "https"
        if tab.certError { return "bad" }
        if !isHttps { return "warn" }
        if tab.mixedContent { return "warn" }
        return "good"
    }

    private func updateShieldButton() {
        guard let tab = activeTab else { return }
        switch securityLevel(for: tab) {
        case "good": shieldButton.tintColor = .systemGreen
        case "bad": shieldButton.tintColor = .systemRed
        default: shieldButton.tintColor = .systemOrange
        }
    }

    @objc private func onShowSecurity() {
        guard let tab = activeTab else { return }
        let isHttps = tab.webView.url?.scheme == "https"
        var issues: [String] = []
        if !isHttps { issues.append("Небезопасное соединение (HTTP)") }
        if tab.certError { issues.append("Ошибка сертификата сайта") }
        if tab.mixedContent { issues.append("На странице есть незащищённый контент") }

        var message = isHttps ? "Соединение зашифровано (HTTPS)" : "Соединение не зашифровано (HTTP)"
        message += issues.isEmpty ? "\n\nПроблем не обнаружено" : "\n\n" + issues.map { "• \($0)" }.joined(separator: "\n")

        let alert = UIAlertController(title: "Анализ безопасности", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "ОК", style: .default))
        present(alert, animated: true)
    }

    // MARK: - Suggestions

    @objc private func onAddressChanged() {
        suggestWorkItem?.cancel()
        let query = addressBar.text?.trimmingCharacters(in: .whitespaces) ?? ""
        guard !query.isEmpty else {
            hideSuggestions()
            return
        }
        let workItem = DispatchWorkItem { [weak self] in
            SuggestClient.fetch(query: query) { items in
                self?.showSuggestions(items)
            }
        }
        suggestWorkItem = workItem
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: workItem)
    }

    private func showSuggestions(_ items: [String]) {
        suggestItems = items
        suggestTable.reloadData()
        let height = min(CGFloat(items.count) * 44, 220)
        suggestHeightConstraint.constant = height
        suggestTable.isHidden = items.isEmpty
        UIView.animate(withDuration: 0.15) { self.view.layoutIfNeeded() }
    }

    private func hideSuggestions() {
        suggestItems = []
        suggestTable.isHidden = true
        suggestHeightConstraint.constant = 0
    }
}

private var tabAssocKey: UInt8 = 0

// MARK: - UITextFieldDelegate

extension BrowserViewController: UITextFieldDelegate {
    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        hideSuggestions()
        navigate(textField.text ?? "")
        textField.resignFirstResponder()
        return true
    }
}

// MARK: - UITableViewDataSource / Delegate

extension BrowserViewController: UITableViewDataSource, UITableViewDelegate {
    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        suggestItems.count
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
        cell.textLabel?.text = suggestItems.indices.contains(indexPath.row) ? suggestItems[indexPath.row] : nil
        cell.textLabel?.font = .systemFont(ofSize: 14)
        return cell
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        guard suggestItems.indices.contains(indexPath.row) else { return }
        let value = suggestItems[indexPath.row]
        hideSuggestions()
        addressBar.text = value
        addressBar.resignFirstResponder()
        navigate(value)
    }
}

// MARK: - WKNavigationDelegate

extension BrowserViewController: WKNavigationDelegate {
    private func tab(for webView: WKWebView) -> Tab? {
        tabs.first { $0.webView === webView }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        guard let tab = tab(for: webView) else { return }
        tab.mixedContent = false
        tab.certError = false
        if tab.id == activeTab?.id {
            updateNavButtons()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let tab = tab(for: webView) else { return }
        webView.evaluateJavaScript("document.title") { [weak tab, weak webView] result, _ in
            guard let tab = tab else { return }
            let jsTitle = result as? String
            tab.title = (jsTitle?.isEmpty == false) ? jsTitle! : (webView?.url?.absoluteString ?? "Новая вкладка")
            tab.titleLabel.text = tab.title
        }
        if tab.id == activeTab?.id {
            updateAddressBar()
            updateNavButtons()
            updateStarButton()
            updateShieldButton()
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard let tab = tab(for: webView) else { return }
        let nsError = error as NSError
        if nsError.domain == NSURLErrorDomain,
           [NSURLErrorServerCertificateHasBadDate, NSURLErrorServerCertificateUntrusted,
            NSURLErrorServerCertificateHasUnknownRoot, NSURLErrorServerCertificateNotYetValid,
            NSURLErrorClientCertificateRejected].contains(nsError.code) {
            tab.certError = true
            if tab.id == activeTab?.id { updateShieldButton() }
        }
    }

    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace

        if space.isProxy(), let credential = ProxyManager.credential() {
            completionHandler(.useCredential, credential)
            return
        }

        if space.authenticationMethod == NSURLAuthenticationMethodServerTrust {
            var error: CFError?
            let isValid: Bool
            if let trust = space.serverTrust {
                isValid = SecTrustEvaluateWithError(trust, &error)
            } else {
                isValid = false
            }
            if !isValid, let tab = tab(for: webView) {
                tab.certError = true
                if tab.id == activeTab?.id { updateShieldButton() }
            }
        }
        completionHandler(.performDefaultHandling, nil)
    }
}
