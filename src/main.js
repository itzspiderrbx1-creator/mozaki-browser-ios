const { loadEnv } = require('./env');
loadEnv();

const { app, BrowserWindow, BrowserView, ipcMain, session, dialog, protocol, net, Menu, safeStorage } = require('electron');
const path = require('path');
const store = require('./store');
const { createSecurityStore, buildReport } = require('./security');
const tor = require('./tor');
const { renderNewTab } = require('./pages');
const { askAi } = require('./ai');

protocol.registerSchemesAsPrivileged([
  { scheme: 'mozaki', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

Menu.setApplicationMenu(null);

const TOR_PROXY = 'socks5://127.0.0.1:9050';
const TAB_BAR_HEIGHT = 90; // #tabbar (44px) + #toolbar (46px), см. style.css
const PANEL_WIDTH = 380 + 24; // ширина самой широкой панели (AI, 380px) + отступы, чтобы BrowserView не перекрывал её

let panelOpen = false;

let mainWindow;
let views = new Map(); // id -> BrowserView
let activeViewId = null;
let nextId = 1;
let anonymousMode = false;

let bookmarks = store.load('bookmarks.json', []);
let nextBookmarkId = bookmarks.reduce((m, b) => Math.max(m, b.id), 0) + 1;

const DEFAULT_SHORTCUTS = [
  { id: 1, title: 'YouTube', url: 'https://www.youtube.com' },
  { id: 2, title: 'Google', url: 'https://www.google.com' },
  { id: 3, title: 'Wikipedia', url: 'https://ru.wikipedia.org' },
  { id: 4, title: 'GitHub', url: 'https://github.com' },
  { id: 5, title: 'Gmail', url: 'https://mail.google.com' },
  { id: 6, title: 'Telegram', url: 'https://web.telegram.org' },
  { id: 7, title: 'VK', url: 'https://vk.com' },
  { id: 8, title: 'ChatGPT', url: 'https://chat.openai.com' }
];
let shortcuts = store.load('shortcuts.json', DEFAULT_SHORTCUTS);
let nextShortcutId = shortcuts.reduce((m, s) => Math.max(m, s.id), 0) + 1;

// ---- Менеджер паролей ----
// passwordSecret хранится как base64 от Buffer, зашифрованного через safeStorage (DPAPI/Keychain).
let savedPasswords = store.load('passwords.json', []);
let nextPasswordId = savedPasswords.reduce((m, p) => Math.max(m, p.id), 0) + 1;
let pendingPasswordCapture = null; // { domain, username, password, pageUrl } — ждёт подтверждения пользователя

function encryptSecret(plain) {
  if (!safeStorage.isEncryptionAvailable()) {
    console.warn('[passwords] Системное шифрование (safeStorage) недоступно — пароли сохраняются в base64, НЕ зашифрованными.');
    return Buffer.from(plain, 'utf-8').toString('base64');
  }
  return safeStorage.encryptString(plain).toString('base64');
}

function decryptSecret(encoded) {
  const buf = Buffer.from(encoded, 'base64');
  if (!safeStorage.isEncryptionAvailable()) return buf.toString('utf-8');
  try {
    return safeStorage.decryptString(buf);
  } catch {
    return '';
  }
}

const securityStore = createSecurityStore();

// ---- История AI-чатов ----
let aiChats = store.load('ai_chats.json', []);
let nextAiChatId = aiChats.reduce((m, c) => Math.max(m, c.id), 0) + 1;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#08080f',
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
  securityStore.remove(view.webContents.id);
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

// ---- AI ----
// Fetch-подобная обёртка поверх net.request конкретной сессии — используется,
// чтобы AI-запросы шли через тот же SOCKS5/Tor прокси, что и сама сессия
// (в отличие от глобального fetch(), который прокси сессии не учитывает).
function createSessionFetch(sess) {
  return (url, options = {}) => new Promise((resolve, reject) => {
    const request = net.request({ method: options.method || 'GET', url, session: sess });
    Object.entries(options.headers || {}).forEach(([key, value]) => request.setHeader(key, value));

    if (options.signal) {
      options.signal.addEventListener('abort', () => request.abort());
    }

    request.on('response', (response) => {
      let data = '';
      response.on('data', (chunk) => { data += chunk.toString('utf-8'); });
      response.on('end', () => {
        resolve({
          ok: response.statusCode >= 200 && response.statusCode < 300,
          status: response.statusCode,
          json: async () => JSON.parse(data),
          text: async () => data,
        });
      });
      response.on('error', reject);
    });
    request.on('error', (err) => {
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      reject(options.signal?.aborted ? abortErr : err);
    });

    if (options.body) request.write(options.body);
    request.end();
  });
}

ipcMain.handle('ai:ask', async (e, { query, history }) => {
  try {
    const fetchImpl = anonymousMode ? createSessionFetch(session.fromPartition('privacy-anon')) : undefined;
    return await askAi(query, history || [], { fetchImpl });
  } catch (err) {
    console.error('ai:ask error', err);
    return 'Ошибка при обращении к AI.';
  }
});

// Вызывается со страницы новой вкладки (mozakiPage.ai.ask) — просит главное окно
// открыть AI-панель и сразу отправить туда вопрос.
ipcMain.handle('ai:openWithQuery', (e, query) => {
  mainWindow.webContents.send('ai:open-with-query', query);
});

// ---- История AI-чатов ----
ipcMain.handle('ai:chats:list', () => aiChats);

ipcMain.handle('ai:chats:save', (e, chat) => {
  const title = chat.title || chat.messages?.[0]?.text?.slice(0, 40) || 'Новый чат';
  if (chat.id) {
    const existing = aiChats.find(c => c.id === chat.id);
    if (existing) {
      existing.title = title;
      existing.messages = chat.messages;
      existing.updatedAt = Date.now();
    } else {
      aiChats.push({ id: chat.id, title, messages: chat.messages, updatedAt: Date.now() });
    }
    store.save('ai_chats.json', aiChats);
    return chat.id;
  }
  const id = nextAiChatId++;
  aiChats.push({ id, title, messages: chat.messages, updatedAt: Date.now() });
  store.save('ai_chats.json', aiChats);
  return id;
});

ipcMain.handle('ai:chats:delete', (e, id) => {
  aiChats = aiChats.filter(c => c.id !== id);
  store.save('ai_chats.json', aiChats);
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

// ---- Виджеты быстрого доступа (новая вкладка) ----
ipcMain.handle('shortcuts:list', () => shortcuts);
ipcMain.handle('shortcuts:add', (e, { url, title }) => {
  let target = url.trim();
  if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
  shortcuts.push({ id: nextShortcutId++, title: title || target, url: target });
  store.save('shortcuts.json', shortcuts);
  return shortcuts;
});
ipcMain.handle('shortcuts:remove', (e, id) => {
  shortcuts = shortcuts.filter(s => s.id !== id);
  store.save('shortcuts.json', shortcuts);
  return shortcuts;
});

// ---- Менеджер паролей ----
ipcMain.handle('passwords:list', () => savedPasswords.map(({ id, domain, username, createdAt }) => ({ id, domain, username, createdAt })));

ipcMain.handle('passwords:reveal', (e, id) => {
  const entry = savedPasswords.find(p => p.id === id);
  return entry ? decryptSecret(entry.secret) : '';
});

ipcMain.handle('passwords:delete', (e, id) => {
  savedPasswords = savedPasswords.filter(p => p.id !== id);
  store.save('passwords.json', savedPasswords);
  return true;
});

ipcMain.handle('passwords:getForDomain', (e, domain) => {
  return savedPasswords
    .filter(p => p.domain === domain)
    .map(p => ({ username: p.username, password: decryptSecret(p.secret) }));
});

// Вызывается со страницы сайта (tab-preload) при сабмите формы с паролем.
ipcMain.on('password:capture', (e, data) => {
  const existing = savedPasswords.find(p => p.domain === data.domain && p.username === data.username);
  if (existing && decryptSecret(existing.secret) === data.password) return; // пароль не изменился — не спрашиваем повторно
  pendingPasswordCapture = data;
  mainWindow.webContents.send('password:prompt', {
    domain: data.domain,
    username: data.username,
    isUpdate: !!existing,
  });
});

ipcMain.handle('password:confirmSave', () => {
  if (!pendingPasswordCapture) return savedPasswords.map(({ id, domain, username, createdAt }) => ({ id, domain, username, createdAt }));
  const { domain, username, password } = pendingPasswordCapture;
  const existing = savedPasswords.find(p => p.domain === domain && p.username === username);
  if (existing) {
    existing.secret = encryptSecret(password);
    existing.updatedAt = Date.now();
  } else {
    savedPasswords.push({ id: nextPasswordId++, domain, username, secret: encryptSecret(password), createdAt: Date.now() });
  }
  store.save('passwords.json', savedPasswords);
  pendingPasswordCapture = null;
  return savedPasswords.map(({ id, domain: d, username: u, createdAt }) => ({ id, domain: d, username: u, createdAt }));
});

ipcMain.handle('password:dismiss', () => {
  pendingPasswordCapture = null;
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
