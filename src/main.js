const { app, BrowserWindow, BrowserView, ipcMain, session, dialog, protocol, net, Menu } = require('electron');
const path = require('path');
const store = require('./store');
const { createSecurityStore, buildReport } = require('./security');
const tor = require('./tor');
const { renderNewTab } = require('./pages');

protocol.registerSchemesAsPrivileged([
  { scheme: 'mozaki', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

Menu.setApplicationMenu(null);

const TOR_PROXY = 'socks5://127.0.0.1:9050';
const TAB_BAR_HEIGHT = 76;
const PANEL_WIDTH = 340 + 24; // ширина панели + отступы, чтобы BrowserView не перекрывал её

let panelOpen = false;

let mainWindow;
let views = new Map(); // id -> BrowserView
let activeViewId = null;
let nextId = 1;
let anonymousMode = false;

let bookmarks = store.load('bookmarks.json', []);
let nextBookmarkId = bookmarks.reduce((m, b) => Math.max(m, b.id), 0) + 1;

const securityStore = createSecurityStore();

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#dee1e6',
    frame: true,
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'ui', 'index.html'));

  mainWindow.on('resize', () => layoutActiveView());

  setAnonymousMode(false).then(() => createTab('mozaki://newtab'));
}

function layoutActiveView() {
  if (!activeViewId) return;
  const view = views.get(activeViewId);
  if (!view) return;
  const bounds = mainWindow.getContentBounds();
  view.setBounds({
    x: 0,
    y: TAB_BAR_HEIGHT,
    width: Math.max(0, bounds.width - (panelOpen ? PANEL_WIDTH : 0)),
    height: bounds.height - TAB_BAR_HEIGHT
  });
}

function sendTabsUpdate() {
  const tabs = Array.from(views.entries()).map(([id, view]) => ({
    id,
    title: view.webContents.getTitle() || 'Новая вкладка',
    url: view.webContents.getURL(),
    active: id === activeViewId
  }));
  mainWindow.webContents.send('tabs:update', tabs);
}

function sendSecurityUpdate(id) {
  if (id !== activeViewId) return;
  const view = views.get(id);
  if (!view) return;
  const url = view.webContents.getURL();
  const report = buildReport(url, securityStore.get(view.webContents.id));
  mainWindow.webContents.send('security:update', report);
}

function createTab(url) {
  const id = nextId++;
  const partition = anonymousMode ? 'privacy-anon' : 'persist:normal';
  const view = new BrowserView({
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'tab-preload.js')
    }
  });

  const wcId = view.webContents.id;
  securityStore.reset(wcId);

  view.webContents.on('page-title-updated', () => {
    sendTabsUpdate();
  });

  view.webContents.on('did-navigate', () => {
    securityStore.reset(wcId);
    sendTabsUpdate();
    mainWindow.webContents.send('nav:update', {
      id,
      url: view.webContents.getURL(),
      canGoBack: view.webContents.canGoBack(),
      canGoForward: view.webContents.canGoForward()
    });
    setTimeout(() => sendSecurityUpdate(id), 400);
  });
  view.webContents.on('did-navigate-in-page', () => sendTabsUpdate());

  view.webContents.on('did-fail-load', (e, errorCode, errorDescription, failedUrl, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 = ERR_ABORTED (обычно повторная навигация)
    mainWindow.webContents.send('nav:error', { id, url: failedUrl, errorCode, errorDescription });
  });

  view.webContents.on('console-message', (e, level, message) => {
    if (typeof message === 'string' && message.includes('Mixed Content')) {
      securityStore.markMixedContent(wcId);
      sendSecurityUpdate(id);
    }
  });

  views.set(id, view);
  view.webContents.loadURL(url);
  switchTab(id);
  return id;
}

function switchTab(id) {
  const view = views.get(id);
  if (!view) return;
  if (activeViewId && views.has(activeViewId)) {
    mainWindow.removeBrowserView(views.get(activeViewId));
  }
  activeViewId = id;
  mainWindow.addBrowserView(view);
  layoutActiveView();
  sendTabsUpdate();
  mainWindow.webContents.send('nav:update', {
    id,
    url: view.webContents.getURL(),
    canGoBack: view.webContents.canGoBack(),
    canGoForward: view.webContents.canGoForward()
  });
  sendSecurityUpdate(id);
}

function closeTab(id) {
  const view = views.get(id);
  if (!view) return;
  if (activeViewId === id) {
    mainWindow.removeBrowserView(view);
    activeViewId = null;
  }
  views.delete(id);
  view.webContents.destroy();

  if (views.size === 0) {
    createTab('mozaki://newtab');
  } else if (!activeViewId) {
    switchTab(Array.from(views.keys())[0]);
  }
  sendTabsUpdate();
}

async function applyProxyToSession(sess) {
  if (anonymousMode) {
    await sess.setProxy({ proxyRules: TOR_PROXY, proxyBypassRules: '<local>' });
  } else {
    await sess.setProxy({ mode: 'direct' });
  }
}

function attachSecurityListeners(sess) {
  sess.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType === 'mainFrame' && details.webContentsId) {
      const headersLower = {};
      for (const key in details.responseHeaders || {}) {
        headersLower[key.toLowerCase()] = details.responseHeaders[key][0];
      }
      securityStore.setHeaders(details.webContentsId, headersLower);
      const ownerId = [...views.entries()].find(([, v]) => v.webContents.id === details.webContentsId)?.[0];
      if (ownerId) sendSecurityUpdate(ownerId);
    }
    callback({ cancel: false });
  });

  sess.webRequest.onBeforeRequest((details, callback) => {
    if (details.webContentsId) {
      securityStore.countRequest(details.webContentsId, details.url);
    }
    callback({ cancel: false });
  });
}

function registerMozakiProtocol(sess) {
  sess.protocol.handle('mozaki', async () => {
    return new Response(renderNewTab(), { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
}

async function setAnonymousMode(enabled) {
  anonymousMode = enabled;
  const normalSess = session.fromPartition('persist:normal');
  const anonSess = session.fromPartition('privacy-anon');
  await applyProxyToSession(normalSess);
  await applyProxyToSession(anonSess);

  if (!normalSess.__mozakiSecurityAttached) {
    attachSecurityListeners(normalSess);
    registerMozakiProtocol(normalSess);
    normalSess.__mozakiSecurityAttached = true;
  }
  if (!anonSess.__mozakiSecurityAttached) {
    attachSecurityListeners(anonSess);
    registerMozakiProtocol(anonSess);
    anonSess.__mozakiSecurityAttached = true;
  }

  if (enabled) {
    // Спуфим User-Agent, чтобы снизить фингерпринтинг, и блокируем реф на смену сайта.
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    anonSess.webRequest.onBeforeSendHeaders((details, callback) => {
      details.requestHeaders['User-Agent'] = ua;
      details.requestHeaders['Referer'] = '';
      callback({ requestHeaders: details.requestHeaders });
    });
  } else {
    anonSess.webRequest.onBeforeSendHeaders(null);
  }
}

app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
  event.preventDefault();
  securityStore.markCertError(webContents.id);
  const ownerId = [...views.entries()].find(([, v]) => v.webContents.id === webContents.id)?.[0];
  if (ownerId) sendSecurityUpdate(ownerId);
  callback(false);
});

ipcMain.handle('tabs:create', (e, url) => createTab(url || 'mozaki://newtab'));
ipcMain.handle('tabs:switch', (e, id) => switchTab(id));
ipcMain.handle('tabs:close', (e, id) => closeTab(id));
ipcMain.handle('tabs:list', () => {
  return Array.from(views.entries()).map(([id, view]) => ({
    id,
    title: view.webContents.getTitle() || 'Новая вкладка',
    url: view.webContents.getURL(),
    active: id === activeViewId
  }));
});

ipcMain.handle('nav:go', (e, url) => {
  const view = views.get(activeViewId);
  if (!view) return;
  let target = url.trim();
  if (!/^https?:\/\//i.test(target) && !/^[a-z]+:\/\//i.test(target)) {
    if (target.includes('.') && !target.includes(' ')) {
      target = 'https://' + target;
    } else {
      target = 'https://www.google.com/search?q=' + encodeURIComponent(target);
    }
  }
  view.webContents.loadURL(target);
});

ipcMain.handle('ui:panel-open', () => {
  panelOpen = true;
  layoutActiveView();
});
ipcMain.handle('ui:panel-close', () => {
  panelOpen = false;
  layoutActiveView();
});

ipcMain.handle('search:suggest', async (e, query) => {
  const q = query.trim();
  if (!q) return [];
  const view = views.get(activeViewId);
  const sess = view ? view.webContents.session : session.defaultSession;
  const url = 'https://suggestqueries.google.com/complete/search?client=firefox&q=' + encodeURIComponent(q);
  try {
    const body = await new Promise((resolve, reject) => {
      const request = net.request({ method: 'GET', url, session: sess });
      let data = '';
      request.on('response', (response) => {
        response.on('data', (chunk) => { data += chunk.toString('utf-8'); });
        response.on('end', () => resolve(data));
        response.on('error', reject);
      });
      request.on('error', reject);
      request.end();
    });
    const parsed = JSON.parse(body);
    return Array.isArray(parsed[1]) ? parsed[1].slice(0, 8) : [];
  } catch {
    return [];
  }
});

ipcMain.handle('nav:back', () => {
  const view = views.get(activeViewId);
  if (view && view.webContents.canGoBack()) view.webContents.goBack();
});
ipcMain.handle('nav:forward', () => {
  const view = views.get(activeViewId);
  if (view && view.webContents.canGoForward()) view.webContents.goForward();
});
ipcMain.handle('nav:reload', () => {
  const view = views.get(activeViewId);
  if (view) view.webContents.reload();
});

ipcMain.handle('anon:toggle', async (e, enabled) => {
  if (enabled) {
    mainWindow.webContents.send('anon:status-text', 'Запускаю Tor…');
    const result = await tor.ensureRunning();
    if (!result.ok) {
      const detail = result.reason === 'not-found'
        ? 'Встроенный Tor не найден. Скачайте Tor Expert Bundle (tor.exe) и положите его в папку "tor" рядом с приложением — либо установите Tor Browser, и он будет обнаружен автоматически.'
        : 'Tor не успел подняться за отведённое время. Попробуйте включить анонимность ещё раз.';
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Не удалось запустить Tor',
        message: 'Анонимный режим не включён.',
        detail
      });
      mainWindow.webContents.send('anon:status-text', '');
      return anonymousMode;
    }
    mainWindow.webContents.send('anon:status-text', '');
  }
  await setAnonymousMode(enabled);
  return anonymousMode;
});
ipcMain.handle('anon:status', () => anonymousMode);

ipcMain.handle('cookies:list', async () => {
  const view = views.get(activeViewId);
  if (!view) return [];
  const url = view.webContents.getURL();
  if (!url) return [];
  const sess = view.webContents.session;
  try {
    const host = new URL(url).hostname;
    const cookies = await sess.cookies.get({});
    return cookies.filter(c => c.domain && (c.domain === host || host.endsWith(c.domain.replace(/^\./, ''))));
  } catch {
    return [];
  }
});

ipcMain.handle('cookies:delete', async (e, cookie) => {
  const view = views.get(activeViewId);
  if (!view) return;
  const sess = view.webContents.session;
  const protocol = cookie.secure ? 'https://' : 'http://';
  const domain = cookie.domain.replace(/^\./, '');
  const url = protocol + domain + cookie.path;
  await sess.cookies.remove(url, cookie.name);
});

ipcMain.handle('cookies:clearAll', async () => {
  const view = views.get(activeViewId);
  if (!view) return;
  const sess = view.webContents.session;
  const cookies = await sess.cookies.get({});
  for (const cookie of cookies) {
    const protocol = cookie.secure ? 'https://' : 'http://';
    const domain = cookie.domain.replace(/^\./, '');
    const url = protocol + domain + cookie.path;
    await sess.cookies.remove(url, cookie.name);
  }
});

// ---- Избранное ----
ipcMain.handle('bookmarks:list', () => bookmarks);
ipcMain.handle('bookmarks:add', (e, { url, title }) => {
  if (bookmarks.some(b => b.url === url)) return bookmarks;
  bookmarks.push({ id: nextBookmarkId++, url, title: title || url, createdAt: Date.now() });
  store.save('bookmarks.json', bookmarks);
  return bookmarks;
});
ipcMain.handle('bookmarks:remove', (e, id) => {
  bookmarks = bookmarks.filter(b => b.id !== id);
  store.save('bookmarks.json', bookmarks);
  return bookmarks;
});
ipcMain.handle('bookmarks:removeByUrl', (e, url) => {
  bookmarks = bookmarks.filter(b => b.url !== url);
  store.save('bookmarks.json', bookmarks);
  return bookmarks;
});

// ---- Безопасность ----
ipcMain.handle('security:get', () => {
  const view = views.get(activeViewId);
  if (!view) return null;
  const url = view.webContents.getURL();
  return buildReport(url, securityStore.get(view.webContents.id));
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  tor.stop();
  if (process.platform !== 'darwin') app.quit();
});
