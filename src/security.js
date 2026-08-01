// Простой офлайн-анализ безопасности сайта: протокол, сертификат, заголовки, трекеры.

const TRACKER_DOMAINS = [
  'google-analytics.com', 'googletagmanager.com', 'doubleclick.net', 'googlesyndication.com',
  'adservice.google.com', 'facebook.net', 'connect.facebook.net', 'hotjar.com',
  'scorecardresearch.com', 'criteo.com', 'taboola.com', 'outbrain.com',
  'mc.yandex.ru', 'top-fwz1.mail.ru', 'top.mail.ru', 'yandex.ru/metrika',
  'segment.io', 'mixpanel.com', 'amplitude.com', 'pixel.facebook.com', 'analytics.tiktok.com'
];

function isTrackerUrl(url) {
  try {
    const host = new URL(url).hostname;
    return TRACKER_DOMAINS.some(d => host === d || host.endsWith('.' + d) || host.includes(d));
  } catch {
    return false;
  }
}

// state: id -> { certError, mixedContent, trackerCount, requestCount, headers }
function createSecurityStore() {
  const state = new Map();

  function reset(id) {
    state.set(id, { certError: false, mixedContent: false, trackerCount: 0, requestCount: 0, headers: {} });
  }

  function get(id) {
    if (!state.has(id)) reset(id);
    return state.get(id);
  }

  return {
    reset,
    get,
    remove(id) { state.delete(id); },
    markCertError(id) { get(id).certError = true; },
    markMixedContent(id) { get(id).mixedContent = true; },
    countRequest(id, url) {
      const s = get(id);
      s.requestCount++;
      if (isTrackerUrl(url)) s.trackerCount++;
    },
    setHeaders(id, headers) {
      get(id).headers = headers;
    }
  };
}

function buildReport(url, s) {
  let protocol = 'http:';
  try { protocol = new URL(url).protocol; } catch {}
  const isHttps = protocol === 'https:';

  const headers = s.headers || {};
  const hsts = !!headers['strict-transport-security'];
  const csp = !!headers['content-security-policy'];
  const xfo = !!headers['x-frame-options'];

  let score = 100;
  const issues = [];

  if (!isHttps) { score -= 40; issues.push('Соединение не зашифровано (HTTP)'); }
  if (s.certError) { score -= 40; issues.push('Проблема с SSL-сертификатом'); }
  if (s.mixedContent) { score -= 15; issues.push('Обнаружен смешанный контент (HTTP внутри HTTPS)'); }
  if (s.trackerCount > 0) {
    score -= Math.min(20, s.trackerCount * 3);
    issues.push(`Обнаружено трекеров: ${s.trackerCount}`);
  }
  if (!hsts) { score -= 5; issues.push('Нет заголовка Strict-Transport-Security'); }
  if (!csp) { score -= 5; issues.push('Нет заголовка Content-Security-Policy'); }
  if (!xfo) { score -= 5; issues.push('Нет заголовка X-Frame-Options'); }

  score = Math.max(0, Math.min(100, score));

  let level = 'good';
  if (score < 50) level = 'bad';
  else if (score < 80) level = 'warn';

  return {
    url, isHttps, certError: s.certError, mixedContent: s.mixedContent,
    trackerCount: s.trackerCount, requestCount: s.requestCount,
    hsts, csp, xfo, score, level, issues
  };
}

module.exports = { createSecurityStore, buildReport, isTrackerUrl };
