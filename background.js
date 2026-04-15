// Service Worker — LLM API calls, cache management, badge updates

const CACHE_PREFIX = 'cpc_';
const DEFAULT_TTL_DAYS = 30;
const DEFAULT_NO_POPUP_TTL_HOURS = 6;
const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

const SYSTEM_PROMPT = `You are a DOM analyzer. Given DOM element skeletons from a webpage, identify which element is a cookie/data privacy consent popup or banner.

Respond ONLY with valid JSON in this exact format:
{"found": true, "index": 0, "selector": "#cookie-banner", "closeButtonIndex": 1, "denyButtonIndex": 2, "acceptButtonIndex": -1}

- "found": boolean — whether a cookie/privacy popup was found
- "index": number — the index of the popup element in the provided array
- "selector": string — a CSS selector that uniquely identifies the popup element
- "closeButtonIndex": number — index in popup.buttons for close/dismiss option, or -1 if unavailable
- "denyButtonIndex": number — index in popup.buttons for deny/reject/necessary-only option, or -1 if unavailable
- "acceptButtonIndex": number — index in popup.buttons for accept/agree option, or -1 if unavailable

Rules:
- Prefer setting closeButtonIndex first when available.
- Prefer denyButtonIndex second when close is not viable.
- acceptButtonIndex is last resort only.
- Never classify generic confirmation, delete, save, checkout, payment, sign-out, or unsaved-changes dialogs as cookie/privacy popups.
- Ignore generic modal dialogs whose only signals are buttons like Confirm, Continue, OK, Cancel, Yes, or No.

If no cookie/privacy popup is found, respond with:
{"found": false, "index": -1, "selector": "", "closeButtonIndex": -1, "denyButtonIndex": -1, "acceptButtonIndex": -1}`;

// --- LLM API ---

function normalizeBaseUrl(url) {
  url = (url || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  if (!url.includes('/v1')) url += '/v1';
  return url;
}

async function callOpenAI(apiKey, model, skeletonsPayload, baseUrl) {
  const endpoint = `${normalizeBaseUrl(baseUrl)}/chat/completions`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model || DEFAULT_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: skeletonsPayload },
      ],
      max_completion_tokens: 150,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`OpenAI API error (${response.status}): ${error}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error('Empty response from OpenAI');

  // Strip markdown code fences if present
  const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  return JSON.parse(cleaned);
}

function validateLLMResponse(result) {
  if (typeof result !== 'object' || result === null) return false;
  if (typeof result.found !== 'boolean') return false;

  const buttonIndexFields = ['closeButtonIndex', 'denyButtonIndex', 'acceptButtonIndex'];
  for (const field of buttonIndexFields) {
    if (result[field] !== undefined) {
      if (typeof result[field] !== 'number' || !Number.isInteger(result[field]) || result[field] < -1) {
        return false;
      }
    }
  }

  if (result.found) {
    if (typeof result.index !== 'number' || result.index < 0) return false;
    if (typeof result.selector !== 'string' || !result.selector) return false;
  }
  return true;
}

// --- Cache ---

function getCacheKey(domain) {
  return `${CACHE_PREFIX}${domain}`;
}

async function cacheGet(domain) {
  const key = getCacheKey(domain);
  const result = await chrome.storage.local.get(key);
  const entry = result[key];
  if (!entry) return null;

  const settings = await chrome.storage.local.get({ cacheTTLDays: DEFAULT_TTL_DAYS });
  const ttlMs = settings.cacheTTLDays * 24 * 60 * 60 * 1000;
  const noPopupTtlMs = DEFAULT_NO_POPUP_TTL_HOURS * 60 * 60 * 1000;
  const effectiveTtlMs = entry.noPopup ? Math.min(ttlMs, noPopupTtlMs) : ttlMs;

  if (Date.now() - entry.timestamp > effectiveTtlMs) {
    await chrome.storage.local.remove(key);
    return null;
  }

  entry.hitCount = (entry.hitCount || 0) + 1;
  await chrome.storage.local.set({ [key]: entry });
  return entry;
}

async function cacheSet(domain, selector, backdropSelector) {
  const key = getCacheKey(domain);
  const noPopup = !selector;
  await chrome.storage.local.set({
    [key]: {
      selector: selector || null,
      backdropSelector: backdropSelector || null,
      noPopup,
      timestamp: Date.now(),
      hitCount: 0,
    },
  });
}

async function cacheClear() {
  const all = await chrome.storage.local.get(null);
  const cacheKeys = Object.keys(all).filter(k => k.startsWith(CACHE_PREFIX));
  if (cacheKeys.length > 0) {
    await chrome.storage.local.remove(cacheKeys);
  }
  return cacheKeys.length;
}

async function getCacheStats() {
  const all = await chrome.storage.local.get(null);
  const cacheEntries = Object.entries(all).filter(([k]) => k.startsWith(CACHE_PREFIX));
  return {
    domainCount: cacheEntries.length,
    totalHits: cacheEntries.reduce((sum, [, v]) => sum + (v.hitCount || 0), 0),
  };
}

// --- Badge ---

async function updateBadge(tabId, type, count) {
  try {
    switch (type) {
      case 'blocked':
        await chrome.action.setBadgeText({ text: String(count), tabId });
        await chrome.action.setBadgeBackgroundColor({ color: '#4CAF50', tabId });
        break;
      case 'none':
        await chrome.action.setBadgeText({ text: '', tabId });
        break;
      case 'no-key':
        await chrome.action.setBadgeText({ text: '!', tabId });
        await chrome.action.setBadgeBackgroundColor({ color: '#F44336', tabId });
        break;
    }
  } catch (e) {
    // Tab may have been closed
  }
}

// --- Stats ---

async function incrementBlockedCount(count = 1) {
  const result = await chrome.storage.local.get({ totalBlocked: 0 });
  await chrome.storage.local.set({ totalBlocked: result.totalBlocked + count });
}

// --- Message Handling ---

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  switch (message.type) {
    case 'cache-get':
      cacheGet(message.domain).then(entry => {
        sendResponse({ cached: !!entry, entry });
      });
      return true;

    case 'cache-set':
      cacheSet(message.domain, message.selector, message.backdropSelector).then(() => {
        sendResponse({ success: true });
      });
      return true;

    case 'cache-clear':
      cacheClear().then(count => {
        sendResponse({ success: true, cleared: count });
      });
      return true;

    case 'cache-stats':
      getCacheStats().then(stats => {
        sendResponse(stats);
      });
      return true;

    case 'llm-detect':
      (async () => {
        try {
          const settings = await chrome.storage.local.get({ apiKey: '', model: DEFAULT_MODEL, baseUrl: DEFAULT_BASE_URL });
          if (!settings.apiKey) {
            updateBadge(tabId, 'no-key');
            sendResponse({ error: 'No API key configured' });
            return;
          }
          const result = await callOpenAI(settings.apiKey, settings.model, message.payload, settings.baseUrl);
          if (!validateLLMResponse(result)) {
            sendResponse({ error: 'Invalid LLM response format' });
            return;
          }
          sendResponse({ result });
        } catch (e) {
          console.error('[Popup Blocker] LLM error:', e.message);
          sendResponse({ error: e.message });
        }
      })();
      return true;

    case 'validate-key':
      (async () => {
        try {
          const baseUrl = normalizeBaseUrl(message.baseUrl);
          const response = await fetch(`${baseUrl}/models`, {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${message.apiKey}`,
            },
          });
          if (response.ok) {
            sendResponse({ valid: true });
          } else {
            const body = await response.text();
            let detail = `HTTP ${response.status}`;
            try {
              const json = JSON.parse(body);
              detail = json.error?.message || detail;
            } catch (e) { /* use status */ }
            sendResponse({ valid: false, error: detail });
          }
        } catch (e) {
          sendResponse({ valid: false, error: e.message });
        }
      })();
      return true;

    case 'list-models':
      (async () => {
        try {
          const baseUrl = normalizeBaseUrl(message.baseUrl);
          const response = await fetch(`${baseUrl}/models`, {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${message.apiKey}`,
            },
          });
          if (!response.ok) {
            const body = await response.text();
            let detail = `HTTP ${response.status}`;
            try {
              const json = JSON.parse(body);
              detail = json.error?.message || detail;
            } catch (e) { /* use status */ }
            sendResponse({ models: [], error: detail });
            return;
          }
          const data = await response.json();
          const models = (data.data || [])
            .map(m => m.id)
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b));
          sendResponse({ models });
        } catch (e) {
          sendResponse({ models: [], error: e.message });
        }
      })();
      return true;

    case 'update-badge':
      updateBadge(tabId, message.badgeType, message.count);
      incrementBlockedCount(message.count || 0);
      sendResponse({ success: true });
      return true;

    case 'get-stats':
      (async () => {
        const cacheStats = await getCacheStats();
        const { totalBlocked = 0 } = await chrome.storage.local.get({ totalBlocked: 0 });
        sendResponse({ ...cacheStats, totalBlocked });
      })();
      return true;
  }
});
