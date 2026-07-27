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
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: #ffffff;
    color: #202124;
  }
  a { text-decoration: none; color: inherit; }
  .logo {
    font-size: 26px;
    font-weight: 700;
    letter-spacing: -0.5px;
  }
  .logo .dot { color: #0078d4; }
  form.search-form {
    display: flex;
    align-items: center;
    gap: 10px;
    background: #f1f3f4;
    border: 1px solid #d0d2d5;
    border-radius: 24px;
    padding: 10px 18px;
  }
  form.search-form:focus-within { border-color: #0078d4; box-shadow: 0 0 0 1px #0078d4; background: #fff; }
  form.search-form input {
    flex: 1;
    border: none;
    background: transparent;
    outline: none;
    font-size: 15px;
    color: #202124;
  }
  form.search-form button {
    border: none;
    background: none;
    cursor: pointer;
    color: #5f6368;
    display: flex;
  }
`;

function renderNewTab() {
  return `<!DOCTYPE html>
<html lang="ru">
<head><meta charset="UTF-8"><title>Mozaki</title>
<style>
  ${BASE_STYLE}
  body { display: flex; align-items: center; justify-content: center; height: 100vh; }
  .wrap { width: 100%; max-width: 560px; padding: 0 24px; text-align: center; }
  .logo { font-size: 44px; margin-bottom: 28px; }
  form.search-form { padding: 14px 20px; }
  form.search-form input { font-size: 16px; }
  .hint { margin-top: 16px; color: #5f6368; font-size: 12px; }
  .search-wrap { position: relative; text-align: left; }
  #suggestList {
    position: absolute;
    top: 54px;
    left: 0;
    right: 0;
    background: #fff;
    border: 1px solid #d0d2d5;
    border-radius: 14px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.15);
    overflow: hidden;
    z-index: 10;
  }
  #suggestList.hidden { display: none; }
  #suggestList .suggest-item {
    padding: 10px 18px;
    font-size: 14px;
    cursor: pointer;
    color: #202124;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  #suggestList .suggest-item:hover,
  #suggestList .suggest-item.active { background: #f1f3f4; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="logo">Mozaki<span class="dot">.</span></div>
    <div class="search-wrap">
      <form class="search-form" action="https://www.google.com/search" method="get" id="searchForm">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5f6368" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="q" name="q" type="text" placeholder="Поиск в интернете" autofocus autocomplete="off" />
      </form>
      <div id="suggestList" class="hidden"></div>
    </div>
    <div class="hint">Результаты — полная выдача Google</div>
  </div>
  <script>
    (function () {
      var input = document.getElementById('q');
      var list = document.getElementById('suggestList');
      var items = [];
      var activeIndex = -1;
      var timer = null;
      var requestId = 0;

      function escapeHtml(str) {
        var div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
      }

      function hide() {
        list.classList.add('hidden');
        list.innerHTML = '';
        items = [];
        activeIndex = -1;
      }

      function go(value) {
        location.href = 'https://www.google.com/search?q=' + encodeURIComponent(value);
      }

      function render(newItems) {
        items = newItems;
        activeIndex = -1;
        if (!items.length) { hide(); return; }
        list.innerHTML = items.map(function (s, i) {
          return '<div class="suggest-item" data-index="' + i + '">' + escapeHtml(s) + '</div>';
        }).join('');
        list.classList.remove('hidden');
        Array.prototype.forEach.call(list.querySelectorAll('.suggest-item'), function (el) {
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
              render(result || []);
            });
          }, 180);
        });

        input.addEventListener('blur', hide);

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
    })();
  </script>
</body>
</html>`;
}

module.exports = { renderNewTab };
