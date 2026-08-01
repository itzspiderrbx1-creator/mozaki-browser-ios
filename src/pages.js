// Генерирует HTML стартовой страницы и страницы результатов поиска Mozaki —
// собственный дизайн поверх выдачи, полученной из Google.

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BASE_STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap');
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: 'Inter', "Segoe UI", system-ui, sans-serif;
    background: linear-gradient(180deg, #0b0b17 0%, #08080f 55%, #05050a 100%);
    color: #ffffff;
  }
  a { text-decoration: none; color: inherit; }
  .logo {
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.5px;
  }
  .logo .dot { color: #7c3aed; }
  form.search-form {
    display: flex;
    align-items: center;
    gap: 10px;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 24px;
    padding: 10px 18px;
    backdrop-filter: blur(20px);
  }
  form.search-form:focus-within { border-color: #7c3aed; box-shadow: 0 0 0 1px #7c3aed; background: rgba(255,255,255,0.09); }
  form.search-form input {
    flex: 1;
    border: none;
    background: transparent;
    outline: none;
    font-size: 15px;
    color: #ffffff;
  }
  form.search-form input::placeholder { color: #9a9aad; }
  form.search-form button {
    border: none;
    background: none;
    cursor: pointer;
    color: #9a9aad;
    display: flex;
  }
  ::-webkit-scrollbar { width: 8px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.12); border-radius: 4px; }
`;

function renderNewTab() {
  return `<!DOCTYPE html>
<html lang="ru">
<head><meta charset="UTF-8"><title>Mozaki</title>
<style>
  ${BASE_STYLE}
  body { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; }
  .wrap { width: 100%; max-width: 560px; padding: 0 24px; text-align: center; }
  .logo { font-size: 44px; margin-bottom: 28px; }
  form.search-form { padding: 14px 20px; }
  form.search-form input { font-size: 16px; }
  .hint { margin-top: 16px; color: #6b6b7d; font-size: 12px; }
  .search-wrap { position: relative; text-align: left; }
  #suggestList {
    position: absolute;
    top: 54px;
    left: 0;
    right: 0;
    background: rgba(16,16,24,0.95);
    backdrop-filter: blur(24px);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 14px;
    box-shadow: 0 8px 30px rgba(0,0,0,0.5);
    overflow: hidden;
    z-index: 10;
  }
  #suggestList.hidden { display: none; }
  #suggestList .suggest-item {
    padding: 10px 18px;
    font-size: 14px;
    cursor: pointer;
    color: #fff;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  #suggestList .suggest-item.ai-suggest { color: #9d4edd; font-weight: 600; border-bottom: 1px solid rgba(255,255,255,0.1); }
  #suggestList .suggest-item:hover,
  #suggestList .suggest-item.active { background: rgba(255,255,255,0.08); }

  .shortcuts {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
    margin-top: 36px;
  }
  .shortcut-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    position: relative;
    width: 76px;
  }
  .shortcut-icon {
    width: 52px;
    height: 52px;
    border-radius: 16px;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.12);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    transition: border-color 0.15s, background 0.15s;
  }
  .shortcut-tile:hover .shortcut-icon { border-color: #7c3aed; background: rgba(124,58,237,0.12); }
  .shortcut-icon img { width: 26px; height: 26px; }
  .shortcut-title {
    font-size: 11px;
    color: #b8b8c8;
    text-align: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    width: 100%;
  }
  .shortcut-del {
    position: absolute;
    top: -6px;
    right: 6px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #f04452;
    color: #fff;
    font-size: 11px;
    display: none;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    line-height: 1;
  }
  .shortcut-tile:hover .shortcut-del { display: flex; }
  .shortcut-add .shortcut-icon { color: #9a9aad; font-size: 22px; }

  .add-form {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.5);
    display: none;
    align-items: center;
    justify-content: center;
    z-index: 50;
  }
  .add-form.open { display: flex; }
  .add-form-card {
    background: rgba(16,16,24,0.97);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 16px;
    padding: 20px;
    width: 300px;
  }
  .add-form-card h3 { margin: 0 0 14px; font-size: 14px; }
  .add-form-card input {
    width: 100%;
    background: rgba(255,255,255,0.06);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 10px;
    padding: 9px 12px;
    color: #fff;
    font-size: 13px;
    margin-bottom: 10px;
    outline: none;
    box-sizing: border-box;
  }
  .add-form-card input:focus { border-color: #7c3aed; }
  .add-form-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 6px; }
  .add-form-actions button {
    border: none;
    border-radius: 8px;
    padding: 7px 14px;
    font-size: 12px;
    cursor: pointer;
    font-family: inherit;
  }
  .add-form-actions .cancel { background: rgba(255,255,255,0.08); color: #b8b8c8; }
  .add-form-actions .confirm { background: #7c3aed; color: #fff; }
  .add-form-actions .confirm:hover { background: #9d4edd; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="logo">Mozaki<span class="dot">.</span></div>
    <div class="search-wrap">
      <form class="search-form" action="https://www.google.com/search" method="get" id="searchForm">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#9a9aad" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="q" name="q" type="text" placeholder="Поиск в интернете или спроси AI" autofocus autocomplete="off" />
      </form>
      <div id="suggestList" class="hidden"></div>
    </div>
    <div class="hint">Результаты — полная выдача Google, вопросы — через Mozaki AI</div>
    <div class="shortcuts" id="shortcuts"></div>
  </div>

  <div class="add-form" id="addForm">
    <div class="add-form-card">
      <h3>Новый виджет</h3>
      <input id="addTitle" type="text" placeholder="Название" autocomplete="off" />
      <input id="addUrl" type="text" placeholder="Адрес сайта" autocomplete="off" />
      <div class="add-form-actions">
        <button class="cancel" id="addCancel">Отмена</button>
        <button class="confirm" id="addConfirm">Добавить</button>
      </div>
    </div>
  </div>

  <script>
    (function () {
      var input = document.getElementById('q');
      var list = document.getElementById('suggestList');
      var items = [];
      var activeIndex = -1;
      var timer = null;
      var requestId = 0;
      var hasAiSuggest = false;

      function escapeHtml(str) {
        var div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
      }

      function looksLikeQuestion(q) {
        var lower = q.toLowerCase();
        return /[а-яё\\w]\\?\\s*$/.test(lower) || /(что|кто|где|когда|почему|зачем|как|сколько|объясни|расскажи)/.test(lower);
      }

      function hide() {
        list.classList.add('hidden');
        list.innerHTML = '';
        items = [];
        activeIndex = -1;
        hasAiSuggest = false;
      }

      function go(value) {
        location.href = 'https://www.google.com/search?q=' + encodeURIComponent(value);
      }

      function askAi(value) {
        if (window.mozakiPage && window.mozakiPage.ai) {
          window.mozakiPage.ai.ask(value);
        }
      }

      function render(query, newItems) {
        items = newItems;
        activeIndex = -1;
        hasAiSuggest = looksLikeQuestion(query);
        var html = '';
        if (hasAiSuggest) {
          html += '<div class="suggest-item ai-suggest" data-ai="1">🤖 Спросить AI: ' + escapeHtml(query) + '</div>';
        }
        if (!items.length && !hasAiSuggest) { hide(); return; }
        html += items.map(function (s, i) {
          return '<div class="suggest-item" data-index="' + i + '">' + escapeHtml(s) + '</div>';
        }).join('');
        list.innerHTML = html;
        list.classList.remove('hidden');
        var aiEl = list.querySelector('[data-ai]');
        if (aiEl) {
          aiEl.addEventListener('mousedown', function (e) {
            e.preventDefault();
            askAi(query);
          });
        }
        Array.prototype.forEach.call(list.querySelectorAll('.suggest-item:not([data-ai])'), function (el) {
          el.addEventListener('mousedown', function (e) {
            e.preventDefault();
            go(items[Number(el.dataset.index)]);
          });
        });
      }

      function updateActive() {
        Array.prototype.forEach.call(list.querySelectorAll('.suggest-item'), function (el, i) {
          el.classList.toggle('active', i === activeIndex);
        });
      }

      if (window.mozakiPage) {
        input.addEventListener('input', function () {
          var query = input.value.trim();
          var currentRequest = ++requestId;
          if (timer) clearTimeout(timer);
          if (!query) { hide(); return; }
          timer = setTimeout(function () {
            window.mozakiPage.suggest(query).then(function (result) {
              if (currentRequest !== requestId) return;
              render(query, result || []);
            });
          }, 180);
        });

        input.addEventListener('blur', function () { setTimeout(hide, 150); });

        input.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowDown' && items.length) {
            e.preventDefault();
            activeIndex = (activeIndex + 1) % items.length;
            updateActive();
          } else if (e.key === 'ArrowUp' && items.length) {
            e.preventDefault();
            activeIndex = (activeIndex - 1 + items.length) % items.length;
            updateActive();
          } else if (e.key === 'Escape') {
            hide();
          } else if (e.key === 'Enter' && activeIndex >= 0 && items[activeIndex] !== undefined) {
            e.preventDefault();
            go(items[activeIndex]);
          }
        });
      }

      // ---- Виджеты быстрого доступа ----
      var shortcutsEl = document.getElementById('shortcuts');
      var addForm = document.getElementById('addForm');
      var addTitle = document.getElementById('addTitle');
      var addUrl = document.getElementById('addUrl');

      function faviconUrl(url) {
        try {
          var host = new URL(url).hostname;
          return 'https://www.google.com/s2/favicons?domain=' + host + '&sz=64';
        } catch (e) { return ''; }
      }

      function renderShortcuts(list) {
        shortcutsEl.innerHTML = '';
        list.forEach(function (s) {
          var tile = document.createElement('div');
          tile.className = 'shortcut-tile';
          tile.innerHTML =
            '<div class="shortcut-del">×</div>' +
            '<div class="shortcut-icon"><img src="' + faviconUrl(s.url) + '" onerror="this.style.display=\\'none\\'" /></div>' +
            '<div class="shortcut-title">' + escapeHtml(s.title) + '</div>';
          tile.addEventListener('click', function (e) {
            if (e.target.classList.contains('shortcut-del')) return;
            if (window.mozakiPage && window.mozakiPage.nav) {
              window.mozakiPage.nav.go(s.url);
            } else {
              location.href = s.url;
            }
          });
          tile.querySelector('.shortcut-del').addEventListener('click', function (e) {
            e.stopPropagation();
            window.mozakiPage.shortcuts.remove(s.id).then(renderShortcuts);
          });
          shortcutsEl.appendChild(tile);
        });

        var addTile = document.createElement('div');
        addTile.className = 'shortcut-tile shortcut-add';
        addTile.innerHTML = '<div class="shortcut-icon">+</div><div class="shortcut-title">Добавить</div>';
        addTile.addEventListener('click', function () {
          addTitle.value = '';
          addUrl.value = '';
          addForm.classList.add('open');
          addTitle.focus();
        });
        shortcutsEl.appendChild(addTile);
      }

      document.getElementById('addCancel').addEventListener('click', function () {
        addForm.classList.remove('open');
      });
      document.getElementById('addConfirm').addEventListener('click', function () {
        var url = addUrl.value.trim();
        if (!url) return;
        window.mozakiPage.shortcuts.add(url, addTitle.value.trim()).then(function (list) {
          renderShortcuts(list);
          addForm.classList.remove('open');
        });
      });

      if (window.mozakiPage) {
        window.mozakiPage.shortcuts.list().then(renderShortcuts);
      }
    })();
  </script>
</body>
</html>`;
}

module.exports = { renderNewTab };
