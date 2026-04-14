// Options page — Settings logic
const apiKeyInput = document.getElementById('apiKey');
const modelSelect = document.getElementById('model');
const saveBtn = document.getElementById('saveBtn');
const saveStatus = document.getElementById('saveStatus');
const statusDot = document.getElementById('statusDot');
const totalBlockedEl = document.getElementById('totalBlocked');
const cachedDomainsEl = document.getElementById('cachedDomains');
const cacheHitsEl = document.getElementById('cacheHits');
const clearCacheBtn = document.getElementById('clearCacheBtn');

// Load saved settings
chrome.storage.local.get({ apiKey: '', model: 'gpt-4o-mini' }, (settings) => {
  apiKeyInput.value = settings.apiKey;
  modelSelect.value = settings.model;
  updateStatusDot(!!settings.apiKey);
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

// Save settings
saveBtn.addEventListener('click', () => {
  const apiKey = apiKeyInput.value.trim();
  const model = modelSelect.value;

  chrome.storage.local.set({ apiKey, model }, () => {
    updateStatusDot(!!apiKey);
    showSaveStatus('✓ Saved');
  });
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

function updateStatusDot(configured) {
  statusDot.className = 'status-dot ' + (configured ? 'configured' : 'not-configured');
  statusDot.title = configured ? 'API key configured' : 'No API key configured';
}

function showSaveStatus(text) {
  saveStatus.textContent = text;
  saveStatus.classList.add('show');
  setTimeout(() => {
    saveStatus.classList.remove('show');
  }, 2500);
}
