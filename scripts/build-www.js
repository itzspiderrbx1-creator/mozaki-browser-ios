// Собирает www/ для Capacitor из общего src/ui/*, тех же файлов, что
// использует Electron-версия. index.html дополняется тегом
// capacitor-bridge.js — на мобильном нет preload.js, поэтому window.mozaki
// собирается отдельным мостом поверх нативного Capacitor-плагина.

const fs = require('fs');
const path = require('path');

const SRC_UI = path.join(__dirname, '..', 'src', 'ui');
const WWW = path.join(__dirname, '..', 'www');
const BRIDGE_SRC = path.join(__dirname, '..', 'src', 'capacitor-bridge.js');

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(from, to) {
  fs.copyFileSync(from, to);
}

function main() {
  ensureCleanDir(WWW);

  for (const name of fs.readdirSync(SRC_UI)) {
    copyFile(path.join(SRC_UI, name), path.join(WWW, name));
  }

  copyFile(BRIDGE_SRC, path.join(WWW, 'capacitor-bridge.js'));

  const indexPath = path.join(WWW, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf-8');
  html = html.replace(
    '<script src="renderer.js"></script>',
    '<script src="capacitor-bridge.js"></script>\n  <script src="renderer.js"></script>'
  );
  fs.writeFileSync(indexPath, html, 'utf-8');

  console.log('www/ собран из src/ui/* +capacitor-bridge.js');
}

main();
