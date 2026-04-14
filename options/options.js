// Options page — Settings logic
const baseUrlInput = document.getElementById('baseUrl');
const apiKeyInput = document.getElementById('apiKey');
const modelSelect = document.getElementById('model');
const saveBtn = document.getElementById('saveBtn');
const saveStatus = document.getElementById('saveStatus');
const statusDot = document.getElementById('statusDot');
const validationMsg = document.getElementById('validationMsg');
const totalBlockedEl = document.getElementById('totalBlocked');
const cachedDomainsEl = document.getElementById('cachedDomains');
const cacheHitsEl = document.getElementById('cacheHits');
const clearCacheBtn = document.getElementById('clearCacheBtn');

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

// Load saved settings
chrome.storage.local.get({ apiKey: '', model: 'gpt-4o-mini', baseUrl: DEFAULT_BASE_URL }, (settings) => {
  baseUrlInput.value = settings.baseUrl || DEFAULT_BASE_URL;
  apiKeyInput.value = settings.apiKey;
  modelSelect.value = settings.model;
  updateStatusDot(settings.apiKey ? 'configured' : 'not-configured');
});

// Load stats
function loadStats() {
  chrome.runtime.sendMessage({ type: 'get-stats' }, (response) => {
    if (response) {
      totalBlockedEl.textContent = response.totalBlocked || 0;
      cachedDomainsEl.textContent = response.domainCount || 0;
      cacheHitsEl.textContent = response.totalHits || 0;
    }
  });
}

loadStats();

// Save settings with validation
saveBtn.addEventListener('click', async () => {
  const apiKey = apiKeyInput.value.trim();
  const model = modelSelect.value;
  const baseUrl = baseUrlInput.value.trim() || DEFAULT_BASE_URL;

  hideValidation();

  if (!apiKey) {
    // Save without validation — heuristics-only mode
    chrome.storage.local.set({ apiKey, model, baseUrl }, () => {
      updateStatusDot('not-configured');
      showSaveStatus('✓ Saved (heuristics only)');
    });
    return;
  }

  // Validate the key against the provider
  saveBtn.disabled = true;
  saveBtn.textContent = 'Validating…';
  updateStatusDot('validating');

  chrome.runtime.sendMessage(
    { type: 'validate-key', apiKey, baseUrl },
    (response) => {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Settings';

      if (response?.valid) {
        chrome.storage.local.set({ apiKey, model, baseUrl }, () => {
          updateStatusDot('configured');
          showSaveStatus('✓ Saved — API key is valid');
          hideValidation();
        });
      } else {
        updateStatusDot('invalid');
        showValidation('error', `Invalid API key or endpoint: ${response?.error || 'Unknown error'}. Settings were not saved.`);
      }
    }
  );
});

// Clear cache
clearCacheBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'cache-clear' }, (response) => {
    if (response?.success) {
      loadStats();
      showSaveStatus(`Cache cleared (${response.cleared} domains)`);
    }
  });
});

function updateStatusDot(state) {
  statusDot.className = 'status-dot ' + state;
  const titles = {
    configured: 'API key valid',
    'not-configured': 'No API key configured',
    invalid: 'API key invalid',
    validating: 'Validating…',
  };
  statusDot.title = titles[state] || '';
}

function showSaveStatus(text) {
  saveStatus.textContent = text;
  saveStatus.classList.add('show');
  setTimeout(() => {
    saveStatus.classList.remove('show');
  }, 3500);
}

function showValidation(type, message) {
  validationMsg.textContent = message;
  validationMsg.className = `validation-msg ${type}`;
}

function hideValidation() {
  validationMsg.className = 'validation-msg hidden';
  validationMsg.textContent = '';
}
