// Логика AI-ответов: поиск контекста (Wikipedia/DuckDuckGo) + генерация через
// OpenRouter (основной, 50 запросов/день бесплатно) с фолбэком на LLM7.io
// (без ключей и регистрации, но с более мягким троттлингом скорости).
//
// fetchImpl можно подменить (main.js передаёт net.request-обёртку поверх Tor-сессии,
// когда в браузере включён анонимный режим) — по умолчанию используется глобальный fetch.

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || '';
const OPENROUTER_MODELS = [
  'nvidia/nemotron-nano-9b-v2:free',
  'openai/gpt-oss-20b:free',
  'google/gemma-4-26b-a4b-it:free',
];
const LLM7_MODELS = ['gpt-oss:20b', 'minimax-m2.7'];

const CASUAL_PATTERNS = [
  'привет', 'приветик', 'здравствуй', 'здравствуйте', 'хай', 'ку', 'йо',
  'как дела', 'как ты', 'что делаешь', 'чем занимаешься',
  'спасибо', 'благодарю', 'пока', 'до свидания', 'увидимся',
  'доброе утро', 'добрый день', 'добрый вечер', 'спокойной ночи',
  'hello', 'hi', 'hey', 'thanks', 'bye',
];

const isCasualChat = (text) => {
  const lower = text.toLowerCase().trim();
  return CASUAL_PATTERNS.some(p => lower === p || lower.startsWith(p + ' ') || lower.startsWith(p + '?') || lower.startsWith(p + '!'));
};

const QUESTION_WORDS = /(что|кто|где|когда|почему|зачем|как|сколько|какой|какая|какое|какие|объясни|расскажи|найди|покажи|дай|означает|значит)/i;

const needsSearch = (text) => {
  if (isCasualChat(text)) return false;
  if (text.includes('?')) return true;
  if (QUESTION_WORDS.test(text)) return true;
  return text.trim().split(/\s+/).length > 5;
};

const detectTone = (text) => {
  const lower = text.toLowerCase();
  if (lower.includes('бро') || lower.includes('ахах') || lower.includes('лол')) return 'молодежный, со сленгом';
  if (lower.includes('согласно') || lower.includes('пожалуйста')) return 'формальный, вежливый';
  return 'нейтральный, простой и понятный';
};

const fetchWithTimeout = async (fetchImpl, url, ms = 5000) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
};

const searchWikipedia = async (fetchImpl, query, lang) => {
  const searchData = await fetchWithTimeout(
    fetchImpl,
    `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=1&format=json&origin=*`
  );
  const title = searchData?.[1]?.[0];
  if (!title) return null;
  const summaryData = await fetchWithTimeout(
    fetchImpl,
    `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
  );
  return summaryData?.extract || null;
};

const searchDuckDuckGo = async (fetchImpl, query) => {
  const data = await fetchWithTimeout(
    fetchImpl,
    `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`
  );
  const results = [];
  if (data.AbstractText) results.push(data.AbstractText);
  if (data.RelatedTopics?.length) {
    data.RelatedTopics.slice(0, 3).forEach(t => { if (t.Text) results.push(t.Text); });
  }
  return results.length > 0 ? results.join('\n\n') : null;
};

const searchWeb = async (fetchImpl, query) => {
  const [ruWiki, enWiki, ddg] = await Promise.all([
    searchWikipedia(fetchImpl, query, 'ru').catch(() => null),
    searchWikipedia(fetchImpl, query, 'en').catch(() => null),
    searchDuckDuckGo(fetchImpl, query).catch(() => null),
  ]);
  return ruWiki || enWiki || ddg || null;
};

const buildMessages = (query, context, tone, history) => {
  const historyMessages = history.map(m => ({
    role: m.type === 'user' ? 'user' : 'assistant',
    content: m.text,
  }));

  return [
    {
      role: 'system',
      content: `Ты — умный собеседник и поисковый ассистент, помнишь весь ход разговора. Отвечай кратко и по делу, без рассуждений вслух, сразу давай финальный ответ. Тон ответа: ${tone}. Отвечай на том же языке, на котором задан вопрос. На приветствия, бытовые фразы и короткие реплики в рамках диалога отвечай естественно, как в живом разговоре, учитывая предыдущие сообщения.${context ? ' Ниже может быть приложена информация из поиска — используй её ТОЛЬКО если она реально относится к вопросу. Если она не по теме — полностью игнорируй её и отвечай сам, своими знаниями. Никогда не пиши фразы вроде "информация не найдена".' : ''}`,
    },
    ...historyMessages,
    {
      role: 'user',
      content: context ? `Вопрос: ${query}\n\nИнформация из поиска:\n${context}` : query,
    },
  ];
};

const callChatApi = async (fetchImpl, url, headers, model, messages) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 40000);
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({ model, messages, temperature: 0.6, max_tokens: 1500 }),
    });
    clearTimeout(timeoutId);

    if (response.status === 429) {
      const err = new Error('HTTP 429');
      err.isRateLimit = true;
      throw err;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error('Empty response');
    return content;
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
};

const callOpenRouter = (fetchImpl, model, messages) => callChatApi(
  fetchImpl,
  'https://openrouter.ai/api/v1/chat/completions',
  { 'Authorization': `Bearer ${OPENROUTER_API_KEY}`, 'Content-Type': 'application/json' },
  model,
  messages
);

const callLLM7 = async (fetchImpl, model, messages) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await callChatApi(fetchImpl, 'https://api.llm7.io/v1/chat/completions', { 'Content-Type': 'application/json' }, model, messages);
    } catch (error) {
      if (error.isRateLimit && attempt < 2) {
        await new Promise(r => setTimeout(r, 1500));
        continue;
      }
      throw error;
    }
  }
};

function buildFinalErrorMessage(attempts) {
  if (attempts.length === 0) return 'Ошибка при обращении к AI. Проверьте интернет.';

  const allRateLimited = attempts.every(a => a.isRateLimit);
  if (allRateLimited) {
    return 'Бесплатный лимит AI на сегодня исчерпан у всех источников. Попробуй через час-другой или завтра — лимит сбрасывается ежедневно.';
  }

  const allTimedOut = attempts.every(a => a.isTimeout);
  if (allTimedOut) {
    return 'AI не отвечает — превышено время ожидания у всех источников. Проверь интернет и попробуй ещё раз.';
  }

  return 'Ошибка при обращении к AI. Проверьте интернет и попробуйте снова.';
}

async function askAi(query, history = [], options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const tone = detectTone(query);
  const context = needsSearch(query) ? await searchWeb(fetchImpl, query).catch(() => null) : null;
  const messages = buildMessages(query, context, tone, history);

  const attempts = [];

  if (OPENROUTER_API_KEY) {
    for (const model of OPENROUTER_MODELS) {
      try {
        return await callOpenRouter(fetchImpl, model, messages);
      } catch (error) {
        attempts.push({ provider: 'openrouter', model, isRateLimit: !!error.isRateLimit, isTimeout: error.name === 'AbortError' });
      }
    }
  }
  for (const model of LLM7_MODELS) {
    try {
      return await callLLM7(fetchImpl, model, messages);
    } catch (error) {
      attempts.push({ provider: 'llm7', model, isRateLimit: !!error?.isRateLimit, isTimeout: error?.name === 'AbortError' });
    }
  }

  return buildFinalErrorMessage(attempts);
}

module.exports = { askAi };
