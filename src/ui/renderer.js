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

const panels = [cookiePanel, bookmarksPanel, securityPanel];
function togglePanel(panel, onOpen) {
  const willOpen = panel.classList.contains('hidden');
  const wasAnyOpen = panels.some(p => !p.classList.contains('hidden'));
  panels.forEach(p => p.classList.add('hidden'));
  if (willOpen) {
    panel.classList.remove('hidden');
    if (!wasAnyOpen) window.mozaki.ui.panelOpen();
    if (onOpen) onOpen();
  } else if (wasAnyOpen) {
    window.mozaki.ui.panelClose();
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

function hideSuggestions() {
  suggestList.classList.add('hidden');
  suggestList.innerHTML = '';
  suggestItems = [];
  suggestActiveIndex = -1;
}

function renderSuggestions(items) {
  suggestItems = items;
  suggestActiveIndex = -1;
  if (!items.length) { hideSuggestions(); return; }
  suggestList.innerHTML = items.map((s, i) => `<div class="suggest-item" data-index="${i}">${escapeHtml(s)}</div>`).join('');
  suggestList.classList.remove('hidden');
  suggestList.querySelectorAll('.suggest-item').forEach((el) => {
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
    renderSuggestions(items);
  }, 180);
});

addressBar.addEventListener('blur', () => hideSuggestions());

addressBar.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' && suggestItems.length) {
    e.preventDefault();
    suggestActiveIndex = (suggestActiveIndex + 1) % suggestItems.length;
    updateActiveHighlight();
    return;
  }
  if (e.key === 'ArrowUp' && suggestItems.length) {
    e.preventDefault();
    suggestActiveIndex = (suggestActiveIndex - 1 + suggestItems.length) % suggestItems.length;
    updateActiveHighlight();
    return;
  }
  if (e.key === 'Escape') {
    hideSuggestions();
    return;
  }
  if (e.key === 'Enter') {
    if (suggestActiveIndex >= 0 && suggestItems[suggestActiveIndex] !== undefined) {
      chooseSuggestion(suggestActiveIndex);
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
