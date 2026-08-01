const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mozaki', {
  tabs: {
    create: (url) => ipcRenderer.invoke('tabs:create', url),
    switch: (id) => ipcRenderer.invoke('tabs:switch', id),
    close: (id) => ipcRenderer.invoke('tabs:close', id),
    list: () => ipcRenderer.invoke('tabs:list'),
    onUpdate: (cb) => ipcRenderer.on('tabs:update', (e, tabs) => cb(tabs))
  },
  nav: {
    go: (url) => ipcRenderer.invoke('nav:go', url),
    back: () => ipcRenderer.invoke('nav:back'),
    forward: () => ipcRenderer.invoke('nav:forward'),
    reload: () => ipcRenderer.invoke('nav:reload'),
    onUpdate: (cb) => ipcRenderer.on('nav:update', (e, data) => cb(data)),
    onError: (cb) => ipcRenderer.on('nav:error', (e, data) => cb(data))
  },
  search: {
    suggest: (query) => ipcRenderer.invoke('search:suggest', query)
  },
  ui: {
    panelOpen: () => ipcRenderer.invoke('ui:panel-open'),
    panelClose: () => ipcRenderer.invoke('ui:panel-close')
  },
  anon: {
    toggle: (enabled) => ipcRenderer.invoke('anon:toggle', enabled),
    status: () => ipcRenderer.invoke('anon:status'),
    onStatusText: (cb) => ipcRenderer.on('anon:status-text', (e, text) => cb(text))
  },
  cookies: {
    list: () => ipcRenderer.invoke('cookies:list'),
    delete: (cookie) => ipcRenderer.invoke('cookies:delete', cookie),
    clearAll: () => ipcRenderer.invoke('cookies:clearAll')
  },
  bookmarks: {
    list: () => ipcRenderer.invoke('bookmarks:list'),
    add: (url, title) => ipcRenderer.invoke('bookmarks:add', { url, title }),
    remove: (id) => ipcRenderer.invoke('bookmarks:remove', id),
    removeByUrl: (url) => ipcRenderer.invoke('bookmarks:removeByUrl', url)
  },
  security: {
    get: () => ipcRenderer.invoke('security:get'),
    onUpdate: (cb) => ipcRenderer.on('security:update', (e, report) => cb(report))
  },
  passwords: {
    list: () => ipcRenderer.invoke('passwords:list'),
    reveal: (id) => ipcRenderer.invoke('passwords:reveal', id),
    delete: (id) => ipcRenderer.invoke('passwords:delete', id),
    confirmSave: () => ipcRenderer.invoke('password:confirmSave'),
    dismiss: () => ipcRenderer.invoke('password:dismiss'),
    onPrompt: (cb) => ipcRenderer.on('password:prompt', (e, data) => cb(data))
  },
  ai: {
    ask: (query, history) => ipcRenderer.invoke('ai:ask', { query, history }),
    onOpenWithQuery: (cb) => ipcRenderer.on('ai:open-with-query', (e, query) => cb(query)),
    chats: {
      list: () => ipcRenderer.invoke('ai:chats:list'),
      save: (chat) => ipcRenderer.invoke('ai:chats:save', chat),
      delete: (id) => ipcRenderer.invoke('ai:chats:delete', id)
    }
  }
});
