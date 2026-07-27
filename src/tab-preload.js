const { contextBridge, ipcRenderer } = require('electron');

// Доступно только на собственных страницах mozaki:// (например newtab) —
// обычным сайтам во вкладке этот API не нужен и не выставляется.
if (location.protocol === 'mozaki:') {
  contextBridge.exposeInMainWorld('mozakiPage', {
    suggest: (query) => ipcRenderer.invoke('search:suggest', query)
  });
}
