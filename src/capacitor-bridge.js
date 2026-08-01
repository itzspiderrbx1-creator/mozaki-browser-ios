// Мост window.mozaki для мобильной (Capacitor) сборки — тот же интерфейс,
// что preload.js даёт в Electron. Фаза 1: реальные вкладки/навигация через
// нативный плагин MozakiNative (Android Kotlin / iOS Swift, пока — один
// активный WebView, полноценный мультитаб — следующая итерация).
// Пароли/закладки/AI и т.д. — ещё заглушки, следующие фазы.

(function () {
  const listeners = {};
  function on(event, cb) {
    (listeners[event] = listeners[event] || []).push(cb);
  }

  const native = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MozakiNative;

  const placeholderTab = { id: 1, title: 'Mozaki', url: '', active: true };

  function reportContentInset() {
    if (!native) return;
    const chromeTop = document.getElementById('chromeTop');
    const height = chromeTop ? Math.ceil(chromeTop.getBoundingClientRect().height) : 0;
    native.setContentInset({ top: height }).catch(() => {});
  }

  window.mozaki = {
    tabs: {
      create: async () => (native ? (await native.tabsCreate({})).id : placeholderTab.id),
      switch: async (id) => { if (native) await native.tabsSwitch({ id }); },
      close: async (id) => { if (native) await native.tabsClose({ id }); },
      list: async () => {
        if (!native) return [placeholderTab];
        const res = await native.tabsList({});
        return res.tabs || [placeholderTab];
      },
      onUpdate: (cb) => {
        on('tabs:update', cb);
        if (native) native.addListener('tabs:update', (data) => cb(data.tabs || [placeholderTab]));
      },
    },
    nav: {
      go: async (url) => { if (native) await native.navGo({ url }); },
      back: async () => { if (native) await native.navBack({}); },
      forward: async () => { if (native) await native.navForward({}); },
      reload: async () => { if (native) await native.navReload({}); },
      onUpdate: (cb) => {
        on('nav:update', cb);
        if (native) native.addListener('nav:update', cb);
      },
      onError: (cb) => on('nav:error', cb),
    },
    search: {
      suggest: async (query) => {
        try {
          const res = await fetch(
            'https://suggestqueries.google.com/complete/search?client=firefox&q=' + encodeURIComponent(query)
          );
          const data = await res.json();
          return Array.isArray(data[1]) ? data[1].slice(0, 8) : [];
        } catch {
          return [];
        }
      },
    },
    ui: {
      panelOpen: async () => {},
      panelClose: async () => {},
    },
    anon: {
      toggle: async () => false,
      status: async () => false,
      onStatusText: (cb) => on('anon:status-text', cb),
    },
    cookies: {
      list: async () => [],
      delete: async () => {},
      clearAll: async () => {},
    },
    bookmarks: {
      list: async () => [],
      add: async () => [],
      remove: async () => [],
      removeByUrl: async () => [],
    },
    security: {
      get: async () => null,
      onUpdate: (cb) => on('security:update', cb),
    },
    passwords: {
      list: async () => [],
      reveal: async () => '',
      delete: async () => {},
      confirmSave: async () => {},
      dismiss: async () => {},
      onPrompt: (cb) => on('password:prompt', cb),
    },
    ai: {
      ask: async () => 'AI пока не подключён в мобильной сборке.',
      onOpenWithQuery: (cb) => on('ai:open-with-query', cb),
      chats: {
        list: async () => [],
        save: async () => null,
        delete: async () => {},
      },
    },
  };

  // Сообщаем нативной стороне высоту HTML-шапки, чтобы WebView вкладки
  // позиционировался ровно под ней (а не под ней+статус-баром и т.п.).
  window.addEventListener('DOMContentLoaded', () => setTimeout(reportContentInset, 50));
  window.addEventListener('resize', reportContentInset);
})();
