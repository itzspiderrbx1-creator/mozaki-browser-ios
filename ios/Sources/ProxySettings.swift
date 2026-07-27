import Foundation
import WebKit
import Network

enum ProxyType: String {
    case http
    case socks5
}

struct ProxySettings {
    var enabled: Bool
    var type: ProxyType
    var host: String
    var port: Int
    var username: String
    var password: String
}

enum ProxyManager {
    private static let defaults = UserDefaults.standard
    private static let key = "mozaki_proxy_settings"

    static func load() -> ProxySettings {
        guard let data = defaults.data(forKey: key),
              let raw = try? JSONDecoder().decode([String: String].self, from: data) else {
            return ProxySettings(enabled: false, type: .socks5, host: "", port: 1080, username: "", password: "")
        }
        return ProxySettings(
            enabled: raw["enabled"] == "1",
            type: ProxyType(rawValue: raw["type"] ?? "socks5") ?? .socks5,
            host: raw["host"] ?? "",
            port: Int(raw["port"] ?? "") ?? 1080,
            username: raw["username"] ?? "",
            password: raw["password"] ?? ""
        )
    }

    static func save(_ settings: ProxySettings) {
        let raw: [String: String] = [
            "enabled": settings.enabled ? "1" : "0",
            "type": settings.type.rawValue,
            "host": settings.host,
            "port": String(settings.port),
            "username": settings.username,
            "password": settings.password
        ]
        if let data = try? JSONEncoder().encode(raw) {
            defaults.set(data, forKey: key)
        }
    }

    /// Возвращает креды для ответа на challenge прокси-авторизации, если она включена.
    static func credential() -> URLCredential? {
        let settings = load()
        guard settings.enabled, !settings.username.isEmpty else { return nil }
        return URLCredential(user: settings.username, password: settings.password, persistence: .forSession)
    }

    /// Применяет (или снимает) прокси-конфигурацию ко всем WKWebView, использующим стандартный datastore.
    @available(iOS 17.0, *)
    static func apply() {
        let settings = load()
        let store = WKWebsiteDataStore.default()
        guard settings.enabled, !settings.host.isEmpty, settings.port > 0 else {
            store.proxyConfigurations = []
            return
        }
        let endpoint = NWEndpoint.hostPort(
            host: NWEndpoint.Host(settings.host),
            port: NWEndpoint.Port(integerLiteral: UInt16(clamping: settings.port))
        )
        let config: ProxyConfiguration
        switch settings.type {
        case .http:
            config = ProxyConfiguration(httpCONNECTProxy: endpoint)
        case .socks5:
            config = ProxyConfiguration(socksv5Proxy: endpoint)
        }
        store.proxyConfigurations = [config]
    }

    static func applyIfAvailable() {
        if #available(iOS 17.0, *) {
            apply()
        }
    }
}
