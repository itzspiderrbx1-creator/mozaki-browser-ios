const { contextBridge, ipcRenderer } = require('electron');

// Доступно только на собственных страницах mozaki:// (например newtab) —
// обычным сайтам во вкладке этот API не нужен и не выставляется.
if (location.protocol === 'mozaki:') {
  contextBridge.exposeInMainWorld('mozakiPage', {
    suggest: (query) => ipcRenderer.invoke('search:suggest', query),
    shortcuts: {
      list: () => ipcRenderer.invoke('shortcuts:list'),
      add: (url, title) => ipcRenderer.invoke('shortcuts:add', { url, title }),
      remove: (id) => ipcRenderer.invoke('shortcuts:remove', id)
    },
    ai: {
      ask: (query) => ipcRenderer.invoke('ai:openWithQuery', query)
    },
    nav: {
      go: (url) => ipcRenderer.invoke('nav:go', url)
    }
  });
}

// ---- Менеджер паролей: детекция форм логина и автозаполнение ----
// Работает на обычных сайтах (не mozaki://), т.к. пароли там и вводят.
if (location.protocol === 'http:' || location.protocol === 'https:') {
  function findUsernameField(form, passwordField) {
    const candidates = form.querySelectorAll('input[type="text"], input[type="email"], input:not([type])');
    for (const el of candidates) {
      if (el === passwordField) continue;
      if (el.offsetParent === null) continue; // скрытое поле
      return el;
    }
    return null;
  }

  function autofillForm(form) {
    const passwordField = form.querySelector('input[type="password"]');
    if (!passwordField || passwordField.value) return;
    ipcRenderer.invoke('passwords:getForDomain', location.hostname).then((creds) => {
      if (!creds || creds.length !== 1) return;
      const usernameField = findUsernameField(form, passwordField);
      if (usernameField && !usernameField.value) {
        usernameField.value = creds[0].username;
        usernameField.dispatchEvent(new Event('input', { bubbles: true }));
      }
      passwordField.value = creds[0].password;
      passwordField.dispatchEvent(new Event('input', { bubbles: true }));
    }).catch(() => {});
  }

  function scanAndAutofill() {
    document.querySelectorAll('form').forEach((form) => {
      if (form.querySelector('input[type="password"]')) autofillForm(form);
    });
  }

  document.addEventListener('DOMContentLoaded', scanAndAutofill);

  let observerTimer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(observerTimer);
    observerTimer = setTimeout(scanAndAutofill, 400);
  });
  document.addEventListener('DOMContentLoaded', () => {
    observer.observe(document.body, { childList: true, subtree: true });
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    const passwordField = form.querySelector('input[type="password"]');
    if (!passwordField || !passwordField.value) return;
    const usernameField = findUsernameField(form, passwordField);
    ipcRenderer.send('password:capture', {
      domain: location.hostname,
      username: usernameField ? usernameField.value : '',
      password: passwordField.value,
      pageUrl: location.href
    });
  }, true);
}
