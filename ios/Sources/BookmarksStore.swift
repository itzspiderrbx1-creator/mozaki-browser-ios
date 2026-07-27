import Foundation

struct Bookmark: Codable {
    let url: String
    let title: String
}

final class BookmarksStore {
    static let shared = BookmarksStore()
    private let key = "mozaki_bookmarks"
    private let defaults = UserDefaults.standard

    func list() -> [Bookmark] {
        guard let data = defaults.data(forKey: key) else { return [] }
        return (try? JSONDecoder().decode([Bookmark].self, from: data)) ?? []
    }

    func contains(_ url: String) -> Bool {
        list().contains { $0.url == url }
    }

    func add(url: String, title: String) {
        if contains(url) { return }
        var items = list()
        items.append(Bookmark(url: url, title: title.isEmpty ? url : title))
        save(items)
    }

    func remove(url: String) {
        save(list().filter { $0.url != url })
    }

    private func save(_ items: [Bookmark]) {
        if let data = try? JSONEncoder().encode(items) {
            defaults.set(data, forKey: key)
        }
    }
}
