# 🛡️ Cookie Popup Blocker

A Manifest V3 Chrome extension that automatically removes cookie consent and privacy popups from web pages.

## How It Works

1. **Heuristic matching** — Instantly removes popups from 80%+ of sites using a curated selector database (OneTrust, Cookiebot, CookieScript, etc.)
2. **LLM fallback** — For unknown popups, sends lightweight DOM skeletons to OpenAI for identification
3. **Per-domain caching** — The LLM is only called once per site; results are cached for 30 days

## Installation

1. Clone this repo
2. Open `chrome://extensions` in Chrome
3. Enable **Developer mode** (toggle in top-right)
4. Click **Load unpacked** and select the `popup-blocker` folder

## Configuration

Click the extension icon → **Options** to:

- Enter your **OpenAI API key** (required for AI detection; heuristics work without it)
- Select the **model** (default: `gpt-4o-mini`)
- View **statistics** and clear the cache

## File Structure

```
popup-blocker/
├── manifest.json              # Manifest V3 config
├── background.js              # Service worker: LLM API, cache, badge
├── content.js                 # Content script: detection orchestration
├── modules/
│   ├── heuristics.js          # Known popup selector database
│   ├── cleanup.js             # DOM removal + scroll restoration
│   ├── overlay-detector.js    # Finds fixed/sticky overlay candidates
│   └── dom-extractor.js       # Builds lightweight DOM skeletons for LLM
├── options/
│   ├── options.html           # Settings page
│   ├── options.js             # Settings logic
│   └── options.css            # Settings styles
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

## Tech Stack

- Vanilla JS — zero dependencies, no build step
- Manifest V3 — modern Chrome extension APIs
- OpenAI Chat Completions API — for unknown popup detection
