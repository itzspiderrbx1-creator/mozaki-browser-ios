// Управляет встроенным процессом Tor: ищет tor.exe (в комплекте приложения
// или в системной установке Tor Browser) и поднимает локальный SOCKS5 на 127.0.0.1:9050.

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const { spawn } = require('child_process');
const { app } = require('electron');

const SOCKS_PORT = 9050;

let torProcess = null;
let starting = null;

function candidatePaths() {
  const list = [];
  // Tor, положенный вместе с приложением (portable Tor Expert Bundle).
  list.push(path.join(process.resourcesPath || '', 'tor', 'tor.exe'));
  list.push(path.join(app.getAppPath(), 'tor', 'tor.exe'));
  // Пользователь может сам положить tor.exe в userData/tor.
  list.push(path.join(app.getPath('userData'), 'tor', 'tor.exe'));
  // Частые пути установки Tor Browser.
  const home = os.homedir();
  list.push(path.join(home, 'Desktop', 'Tor Browser', 'Browser', 'TorBrowser', 'Tor', 'tor.exe'));
  list.push(path.join(home, 'Downloads', 'Tor Browser', 'Browser', 'TorBrowser', 'Tor', 'tor.exe'));
  list.push('C:\\Program Files\\Tor Browser\\Browser\\TorBrowser\\Tor\\tor.exe');
  list.push('C:\\Program Files (x86)\\Tor Browser\\Browser\\TorBrowser\\Tor\\tor.exe');
  return list;
}

function findTorBinary() {
  for (const p of candidatePaths()) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

function checkPortOpen(port, host, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const finish = (ok) => { socket.removeAllListeners(); socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function isSocksReachable() {
  return checkPortOpen(SOCKS_PORT, '127.0.0.1', 1200);
}

function writeTorrc() {
  const dataDir = path.join(app.getPath('userData'), 'tor-data');
  fs.mkdirSync(dataDir, { recursive: true });
  const torrcPath = path.join(app.getPath('userData'), 'torrc');
  const content = [
    `SocksPort 127.0.0.1:${SOCKS_PORT}`,
    `DataDirectory ${dataDir}`,
    'AvoidDiskWrites 1',
    'ClientOnly 1'
  ].join('\n');
  fs.writeFileSync(torrcPath, content, 'utf-8');
  return torrcPath;
}

// Возвращает { ok, reason, viaExternal }
async function ensureRunning(onStatus) {
  if (await isSocksReachable()) {
    return { ok: true, viaExternal: true };
  }
  if (torProcess) {
    // Уже запускаем/запустили свой процесс, ждём готовности порта.
  } else {
    const binary = findTorBinary();
    if (!binary) {
      return { ok: false, reason: 'not-found' };
    }
    const torrcPath = writeTorrc();
    onStatus && onStatus('starting');
    torProcess = spawn(binary, ['-f', torrcPath], { windowsHide: true });
    torProcess.on('exit', () => { torProcess = null; });
    torProcess.stderr && torProcess.stderr.on('data', () => {});
  }

  if (starting) return starting;
  starting = (async () => {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (await isSocksReachable()) return { ok: true, viaExternal: false };
      await new Promise(r => setTimeout(r, 500));
    }
    return { ok: false, reason: 'timeout' };
  })();
  const result = await starting;
  starting = null;
  return result;
}

function stop() {
  if (torProcess) {
    try { torProcess.kill(); } catch {}
    torProcess = null;
  }
}

module.exports = { ensureRunning, stop, findTorBinary, SOCKS_PORT };
