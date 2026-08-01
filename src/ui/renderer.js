const tabsEl = document.getElementById('tabs');
const addressBar = document.getElementById('addressBar');
const cookiePanel = document.getElementById('cookiePanel');
const cookieList = document.getElementById('cookieList');
const anonBtn = document.getElementById('anonBtn');
const starBtn = document.getElementById('starBtn');
const shieldBtn = document.getElementById('shieldBtn');
const bookmarksPanel = document.getElementById('bookmarksPanel');
const bookmarksList = document.getElementById('bookmarksList');
const securityPanel = document.getElementById('securityPanel');
const securityBody = document.getElementById('securityBody');
const passwordsPanel = document.getElementById('passwordsPanel');
const passwordsList = document.getElementById('passwordsList');
const aiPanel = document.getElementById('aiPanel');

const panels = [cookiePanel, bookmarksPanel, securityPanel, passwordsPanel, aiPanel];

// Единственный способ показать панель — гарантирует, что все остальные всегда скрыты.
function showOnlyPanel(panel, onOpen) {
  panels.forEach(p => p.classList.toggle('hidden', p !== panel));
  window.mozaki.ui.panelOpen();
  if (onOpen) onOpen();
}

function hideAllPanels() {
  const wasAnyOpen = panels.some(p => !p.classList.contains('hidden'));
  panels.forEach(p => p.classList.add('hidden'));
  if (wasAnyOpen) window.mozaki.ui.panelClose();
}

function togglePanel(panel, onOpen) {
  const willOpen = panel.classList.contains('hidden');
  if (willOpen) {
    showOnlyPanel(panel, onOpen);
  } else {
    hideAllPanels();
  }
}

function closePanel(panel) {
  if (panel.classList.contains('hidden')) return;
  panel.classList.add('hidden');
  if (!panels.some(p => !p.classList.contains('hidden'))) window.mozaki.ui.panelClose();
}

let currentUrl = '';

const ICON_X = '<svg class="icon" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const ICON_LOCK = '<svg class="icon" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const ICON_WARNING = '<svg class="icon" viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';

function renderTabs(tabs) {
  tabsEl.innerHTML = '';
  tabs.forEach(tab => {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.active ? ' active' : '');
    el.innerHTML = `<span class="tab-title">${escapeHtml(tab.title)}</span><span class="tab-close">${ICON_X}</span>`;
    el.querySelector('.tab-title').addEventListener('click', () => window.mozaki.tabs.switch(tab.id));
    el.querySelector('.tab-close').addEventListener('click', (e) => {
      e.stopPropagation();
      window.mozaki.tabs.close(tab.id);
    });
    tabsEl.appendChild(el);
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

window.mozaki.tabs.onUpdate(renderTabs);
function displayUrl(url) {
  if (!url || url === 'about:blank') return '';
  if (url.startsWith('mozaki://newtab')) return '';
  return url;
}

window.mozaki.nav.onUpdate(async (data) => {
  currentUrl = data.url === 'about:blank' ? '' : data.url;
  addressBar.value = displayUrl(currentUrl);
  if (!cookiePanel.classList.contains('hidden')) loadCookies();
  await refreshStarState();
});

const errorToast = document.getElementById('errorToast');
let toastTimer = null;
window.mozaki.nav.onError((data) => {
  let reason = data.errorDescription || 'Не удалось загрузить страницу';
  if (data.errorCode === -130) reason = 'Не удалось подключиться к прокси (проверьте, запущен ли Tor)';
  errorToast.textContent = `Ошибка загрузки: ${reason}`;
  errorToast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => errorToast.classList.add('hidden'), 6000);
});

document.getElementById('newTabBtn').addEventListener('click', () => window.mozaki.tabs.create());
document.getElementById('backBtn').addEventListener('click', () => window.mozaki.nav.back());
document.getElementById('fwdBtn').addEventListener('click', () => window.mozaki.nav.forward());
document.getElementById('reloadBtn').addEventListener('click', () => window.mozaki.nav.reload());

const suggestList = document.getElementById('suggestList');
let suggestItems = [];
let suggestActiveIndex = -1;
let suggestTimer = null;
let suggestRequestId = 0;
let suggestHasAi = false;
let suggestQuery = '';

function looksLikeQuestion(q) {
  const lower = q.toLowerCase();
  return /\?\s*$/.test(lower) || /(что|кто|где|когда|почему|зачем|как|сколько|объясни|расскажи)/.test(lower);
}

function hideSuggestions() {
  suggestList.classList.add('hidden');
  suggestList.innerHTML = '';
  suggestItems = [];
  suggestActiveIndex = -1;
  suggestHasAi = false;
}

function openAiWithQuery(query) {
  showOnlyPanel(aiPanel);
  sendAiMessage(query);
}

function renderSuggestions(query, items) {
  suggestItems = items;
  suggestActiveIndex = -1;
  suggestQuery = query;
  suggestHasAi = looksLikeQuestion(query);

  if (!items.length && !suggestHasAi) { hideSuggestions(); return; }

  let html = '';
  if (suggestHasAi) {
    html += `<div class="suggest-item ai-suggest" data-ai="1">🤖 Спросить AI: ${escapeHtml(query)}</div>`;
  }
  html += items.map((s, i) => `<div class="suggest-item" data-index="${i}">${escapeHtml(s)}</div>`).join('');
  suggestList.innerHTML = html;
  suggestList.classList.remove('hidden');

  const aiEl = suggestList.querySelector('[data-ai]');
  if (aiEl) {
    aiEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
      hideSuggestions();
      openAiWithQuery(query);
    });
  }
  suggestList.querySelectorAll('.suggest-item:not([data-ai])').forEach((el) => {
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      chooseSuggestion(Number(el.dataset.index));
    });
  });
}

function chooseSuggestion(index) {
  const value = suggestItems[index];
  if (value === undefined) return;
  addressBar.value = value;
  hideSuggestions();
  window.mozaki.nav.go(value);
}

function totalSuggestSlots() {
  return (suggestHasAi ? 1 : 0) + suggestItems.length;
}

function updateActiveHighlight() {
  suggestList.querySelectorAll('.suggest-item').forEach((el, i) => {
    el.classList.toggle('active', i === suggestActiveIndex);
  });
}

addressBar.addEventListener('input', () => {
  const query = addressBar.value.trim();
  const requestId = ++suggestRequestId;
  if (suggestTimer) clearTimeout(suggestTimer);
  if (!query) { hideSuggestions(); return; }
  suggestTimer = setTimeout(async () => {
    const items = await window.mozaki.search.suggest(query);
    if (requestId !== suggestRequestId) return;
    renderSuggestions(query, items || []);
  }, 180);
});

addressBar.addEventListener('blur', () => setTimeout(hideSuggestions, 150));

addressBar.addEventListener('keydown', (e) => {
  const total = totalSuggestSlots();
  if (e.key === 'ArrowDown' && total) {
    e.preventDefault();
    suggestActiveIndex = (suggestActiveIndex + 1) % total;
    updateActiveHighlight();
    return;
  }
  if (e.key === 'ArrowUp' && total) {
    e.preventDefault();
    suggestActiveIndex = (suggestActiveIndex - 1 + total) % total;
    updateActiveHighlight();
    return;
  }
  if (e.key === 'Escape') {
    hideSuggestions();
    return;
  }
  if (e.key === 'Enter') {
    if (suggestActiveIndex === 0 && suggestHasAi) {
      hideSuggestions();
      openAiWithQuery(suggestQuery);
      return;
    }
    const itemIndex = suggestHasAi ? suggestActiveIndex - 1 : suggestActiveIndex;
    if (suggestActiveIndex >= 0 && suggestItems[itemIndex] !== undefined) {
      chooseSuggestion(itemIndex);
    } else {
      hideSuggestions();
      window.mozaki.nav.go(addressBar.value);
    }
  }
});

const anonLabel = anonBtn.querySelector('span');

anonBtn.addEventListener('click', async () => {
  anonBtn.disabled = true;
  const enabled = await window.mozaki.anon.toggle(!anonBtn.classList.contains('active'));
  anonBtn.disabled = false;
  anonBtn.classList.toggle('active', enabled);
  anonLabel.textContent = enabled ? 'Анонимно (Tor)' : 'Анонимность';
});

window.mozaki.anon.onStatusText((text) => {
  anonLabel.textContent = text || (anonBtn.classList.contains('active') ? 'Анонимно (Tor)' : 'Анонимность');
});

window.mozaki.anon.status().then(enabled => {
  anonBtn.classList.toggle('active', enabled);
  anonLabel.textContent = enabled ? 'Анонимно (Tor)' : 'Анонимность';
});

document.getElementById('cookieBtn').addEventListener('click', () => {
  togglePanel(cookiePanel, loadCookies);
});
document.getElementById('closeCookiePanel').addEventListener('click', () => closePanel(cookiePanel));
document.getElementById('clearCookiesBtn').addEventListener('click', async () => {
  await window.mozaki.cookies.clearAll();
  loadCookies();
});

async function loadCookies() {
  const cookies = await window.mozaki.cookies.list();
  cookieList.innerHTML = '';
  if (cookies.length === 0) {
    cookieList.innerHTML = '<div class="cookie-empty">Нет cookies для этого сайта</div>';
    return;
  }
  cookies.forEach(c => {
    const item = document.createElement('div');
    item.className = 'cookie-item';
    item.innerHTML = `
      <div class="cookie-name">${escapeHtml(c.name)}</div>
      <div class="cookie-value">${escapeHtml(c.value)}</div>
      <div class="cookie-meta">
        <span>${escapeHtml(c.domain)}${c.secure ? ' ' + ICON_LOCK : ''}${c.session ? ' • session' : ''}</span>
        <button class="del-btn">удалить</button>
      </div>
    `;
    item.querySelector('.del-btn').addEventListener('click', async () => {
      await window.mozaki.cookies.delete(c);
      loadCookies();
    });
    cookieList.appendChild(item);
  });
}

// ---- Избранное ----
async function refreshStarState() {
  if (!currentUrl) { starBtn.classList.remove('active'); return; }
  const list = await window.mozaki.bookmarks.list();
  const found = list.some(b => b.url === currentUrl);
  starBtn.classList.toggle('active', found);
}

starBtn.addEventListener('click', async () => {
  if (!currentUrl) return;
  const list = await window.mozaki.bookmarks.list();
  const found = list.some(b => b.url === currentUrl);
  if (found) {
    await window.mozaki.bookmarks.removeByUrl(currentUrl);
  } else {
    await window.mozaki.bookmarks.add(currentUrl, addressBar.value);
  }
  await refreshStarState();
  if (!bookmarksPanel.classList.contains('hidden')) loadBookmarks();
});

document.getElementById('bookmarksBtn').addEventListener('click', () => {
  togglePanel(bookmarksPanel, loadBookmarks);
});
document.getElementById('closeBookmarksPanel').addEventListener('click', () => closePanel(bookmarksPanel));

async function loadBookmarks() {
  const list = await window.mozaki.bookmarks.list();
  bookmarksList.innerHTML = '';
  if (list.length === 0) {
    bookmarksList.innerHTML = '<div class="security-ok">Пока нет избранных страниц</div>';
    return;
  }
  list.slice().reverse().forEach(b => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = `
      <div class="item-title">${escapeHtml(b.title)}</div>
      <div class="item-url">${escapeHtml(b.url)}</div>
      <div class="item-meta">
        <span></span>
        <button class="del-btn">удалить</button>
      </div>
    `;
    item.addEventListener('click', () => window.mozaki.nav.go(b.url));
    item.querySelector('.del-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      await window.mozaki.bookmarks.remove(b.id);
      loadBookmarks();
      refreshStarState();
    });
    bookmarksList.appendChild(item);
  });
}

// ---- Безопасность ----
document.getElementById('shieldBtn').addEventListener('click', () => {
  togglePanel(securityPanel, loadSecurity);
});
document.getElementById('closeSecurityPanel').addEventListener('click', () => closePanel(securityPanel));

window.mozaki.security.onUpdate((report) => {
  updateShieldIcon(report);
  if (!securityPanel.classList.contains('hidden')) renderSecurity(report);
});

function updateShieldIcon(report) {
  shieldBtn.classList.remove('level-good', 'level-warn', 'level-bad');
  if (report) shieldBtn.classList.add('level-' + report.level);
}

async function loadSecurity() {
  const report = await window.mozaki.security.get();
  updateShieldIcon(report);
  renderSecurity(report);
}

function renderSecurity(report) {
  if (!report) {
    securityBody.innerHTML = '<div class="security-ok">Нет данных</div>';
    return;
  }
  const issuesHtml = report.issues.length
    ? report.issues.map(i => `<div class="security-issue">${ICON_WARNING} ${escapeHtml(i)}</div>`).join('')
    : '<div class="security-ok">Проблем не обнаружено</div>';

  securityBody.innerHTML = `
    <div class="security-score ${report.level}">${report.score}</div>
    <div class="security-label">${report.isHttps ? 'Соединение зашифровано (HTTPS)' : 'Небезопасное соединение (HTTP)'}</div>
    ${issuesHtml}
  `;
}

window.mozaki.tabs.list().then(renderTabs);
refreshStarState();

// ---- Менеджер паролей ----
document.getElementById('passwordsBtn').addEventListener('click', () => {
  togglePanel(passwordsPanel, loadPasswords);
});
document.getElementById('closePasswordsPanel').addEventListener('click', () => closePanel(passwordsPanel));

async function loadPasswords() {
  const list = await window.mozaki.passwords.list();
  passwordsList.innerHTML = '';
  if (list.length === 0) {
    passwordsList.innerHTML = '<div class="security-ok">Пока нет сохранённых паролей</div>';
    return;
  }
  list.slice().reverse().forEach(p => {
    const item = document.createElement('div');
    item.className = 'list-item password-item';
    item.innerHTML = `
      <div class="item-title">${escapeHtml(p.domain)}</div>
      <div class="item-url">${escapeHtml(p.username)}</div>
      <div class="pw-value">
        <span class="pw-dots" data-revealed="false">••••••••</span>
        <button class="pw-toggle">показать</button>
      </div>
      <div class="item-meta">
        <span></span>
        <button class="del-btn">удалить</button>
      </div>
    `;
    const dots = item.querySelector('.pw-dots');
    const toggleBtn = item.querySelector('.pw-toggle');
    toggleBtn.addEventListener('click', async () => {
      if (dots.dataset.revealed === 'true') {
        dots.textContent = '••••••••';
        dots.dataset.revealed = 'false';
        toggleBtn.textContent = 'показать';
      } else {
        const pwd = await window.mozaki.passwords.reveal(p.id);
        dots.textContent = pwd || '(пусто)';
        dots.dataset.revealed = 'true';
        toggleBtn.textContent = 'скрыть';
      }
    });
    item.querySelector('.del-btn').addEventListener('click', async () => {
      await window.mozaki.passwords.delete(p.id);
      loadPasswords();
    });
    passwordsList.appendChild(item);
  });
}

const savePasswordBar = document.getElementById('savePasswordBar');
const spbSub = document.getElementById('spbSub');
const spbTitle = document.getElementById('spbTitle');

window.mozaki.passwords.onPrompt((data) => {
  spbTitle.textContent = data.isUpdate ? 'Обновить пароль?' : 'Сохранить пароль?';
  spbSub.textContent = `${data.username || 'без имени'} — ${data.domain}`;
  savePasswordBar.classList.remove('hidden');
});

document.getElementById('spbSave').addEventListener('click', async () => {
  await window.mozaki.passwords.confirmSave();
  savePasswordBar.classList.add('hidden');
  if (!passwordsPanel.classList.contains('hidden')) loadPasswords();
});
document.getElementById('spbDismiss').addEventListener('click', async () => {
  await window.mozaki.passwords.dismiss();
  savePasswordBar.classList.add('hidden');
});

// ---- AI-чат ----
const aiMessages = document.getElementById('aiMessages');
const aiChatsList = document.getElementById('aiChatsList');
const aiInput = document.getElementById('aiInput');
const aiSendBtn = document.getElementById('aiSendBtn');
let aiHistory = [];
let aiLoading = false;
let currentAiChatId = null;

function aiEscapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderAiMarkdown(text) {
  const codeBlocks = [];
  let working = text.replace(/```(\w+)?\n?([\s\S]*?)```/g, (match, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang: lang || '', code: code.replace(/\n$/, '') });
    return `CODEBLOCK${idx}`;
  });
  working = aiEscapeHtml(working);
  working = working.replace(/`([^`]+)`/g, '<code class="ai-inline-code">$1</code>');
  working = working.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  working = working.replace(/\n/g, '<br>');
  working = working.replace(/CODEBLOCK(\d+)/g, (match, idx) => {
    const block = codeBlocks[Number(idx)];
    return `<pre class="ai-code-block"><code>${aiEscapeHtml(block.code)}</code></pre>`;
  });
  return working;
}

function addAiMessage(text, type) {
  if (aiMessages.querySelector('.ai-empty')) aiMessages.innerHTML = '';
  const el = document.createElement('div');
  el.className = `ai-message ${type}`;
  if (type === 'bot' && text === 'loading') el.id = 'ai-loading-msg';

  const content = document.createElement('div');
  content.className = 'ai-message-content';
  if (type === 'bot' && text === 'loading') {
    content.innerHTML = '<div class="ai-loading-dots"><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>';
  } else if (type === 'bot') {
    content.innerHTML = renderAiMarkdown(text);
  } else {
    content.textContent = text;
  }
  el.appendChild(content);
  aiMessages.appendChild(el);
  setTimeout(() => { aiMessages.scrollTop = aiMessages.scrollHeight; }, 0);
}

async function saveCurrentAiChat() {
  if (aiHistory.length === 0) return;
  const id = await window.mozaki.ai.chats.save({ id: currentAiChatId, messages: aiHistory });
  currentAiChatId = id;
}

async function sendAiMessage(query) {
  const text = (query !== undefined ? query : aiInput.value).trim();
  if (!text || aiLoading) return;
  aiLoading = true;
  aiSendBtn.disabled = true;

  addAiMessage(text, 'user');
  const historySnapshot = aiHistory.slice();
  aiHistory.push({ text, type: 'user' });

  addAiMessage('loading', 'bot');
  const answer = await window.mozaki.ai.ask(text, historySnapshot);
  const loadingEl = document.getElementById('ai-loading-msg');
  if (loadingEl) loadingEl.remove();
  addAiMessage(answer, 'bot');
  aiHistory.push({ text: answer, type: 'bot' });

  aiInput.value = '';
  aiLoading = false;
  aiSendBtn.disabled = false;

  await saveCurrentAiChat();
}

aiSendBtn.addEventListener('click', () => sendAiMessage());
aiInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') sendAiMessage();
});

document.getElementById('aiBtn').addEventListener('click', () => {
  togglePanel(aiPanel, () => aiInput.focus());
});
document.getElementById('closeAiPanel').addEventListener('click', () => closePanel(aiPanel));
document.getElementById('aiNewChatBtn').addEventListener('click', () => {
  aiChatsList.classList.add('hidden');
  aiMessages.classList.remove('hidden');
  aiHistory = [];
  currentAiChatId = null;
  aiMessages.innerHTML = '<div class="ai-empty">Спроси что угодно</div>';
});

function loadAiChat(chat) {
  currentAiChatId = chat.id;
  aiHistory = chat.messages.slice();
  aiMessages.innerHTML = '';
  aiHistory.forEach(m => addAiMessage(m.text, m.type));
  aiChatsList.classList.add('hidden');
  aiMessages.classList.remove('hidden');
}

async function renderAiChatsList() {
  const chats = await window.mozaki.ai.chats.list();
  aiChatsList.innerHTML = '';
  if (chats.length === 0) {
    aiChatsList.innerHTML = '<div class="ai-empty">Пока нет сохранённых чатов</div>';
    return;
  }
  chats.slice().reverse().forEach(chat => {
    const item = document.createElement('div');
    item.className = 'list-item';
    item.innerHTML = `
      <div class="item-title">${escapeHtml(chat.title)}</div>
      <div class="item-meta">
        <span></span>
        <button class="del-btn">удалить</button>
      </div>
    `;
    item.addEventListener('click', () => loadAiChat(chat));
    item.querySelector('.del-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      await window.mozaki.ai.chats.delete(chat.id);
      if (currentAiChatId === chat.id) {
        currentAiChatId = null;
        aiHistory = [];
      }
      renderAiChatsList();
    });
    aiChatsList.appendChild(item);
  });
}

document.getElementById('aiHistoryBtn').addEventListener('click', () => {
  const willShow = aiChatsList.classList.contains('hidden');
  if (willShow) {
    aiMessages.classList.add('hidden');
    aiChatsList.classList.remove('hidden');
    renderAiChatsList();
  } else {
    aiChatsList.classList.add('hidden');
    aiMessages.classList.remove('hidden');
  }
});

window.mozaki.ai.onOpenWithQuery((query) => {
  showOnlyPanel(aiPanel);
  aiChatsList.classList.add('hidden');
  aiMessages.classList.remove('hidden');
  sendAiMessage(query);
});
