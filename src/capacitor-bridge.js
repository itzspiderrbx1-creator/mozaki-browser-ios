// Мост window.mozaki для мобильной (Capacitor) сборки — тот же интерфейс,
// что preload.js даёт в Electron. Фаза 0: заглушки, чтобы общий renderer.js
// вообще запускался без ошибок на телефоне. Реальную работу вкладок,
// паролей и т.д. подключаем в следующих фазах через нативный плагин
// MozakiNative (Android Kotlin / iOS Swift).

(function () {
  const listeners = {};
  function on(event, cb) {
    (listeners[event] = listeners[event] || []).push(cb);
  }
  function emit(event, ...args) {
    (listeners[event] || []).forEach((cb) => cb(...args));
  }

  window.mozaki = {
    tabs: {
      create: async () => null,
      switch: async () => {},
      close: async () => {},
      list: async () => [],
      onUpdate: (cb) => on('tabs:update', cb),
    },
    nav: {
      go: async () => {},
      back: async () => {},
      forward: async () => {},
      reload: async () => {},
      onUpdate: (cb) => on('nav:update', cb),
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
      ask: async () => 'AI пока не подключён в мобильной сборке (Фаза 0).',
      onOpenWithQuery: (cb) => on('ai:open-with-query', cb),
      chats: {
        list: async () => [],
        save: async () => null,
        delete: async () => {},
      },
    },
  };
})();
