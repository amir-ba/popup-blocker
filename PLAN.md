# Cookie/Privacy Popup Blocker — Chrome Extension Plan

## Summary

A Manifest V3 Chrome extension that automatically removes cookie consent / data privacy popups from web pages. Uses a layered approach:

1. **Instant heuristic matching** for known popups (~80% of sites, free)
2. **LLM-powered detection** (OpenAI) as fallback for unknown popups
3. **Per-domain caching** so the LLM is only called once per site

Runs silently with a settings-only options page.

---

## Architecture Decisions

| Decision | Choice | Rationale |
|---|---|---|
| LLM Provider | OpenAI only | Anthropic blocked by CORS in browser; OpenAI works direct |
| DOM Strategy | Overlay candidates only | Sending full DOM wastes tokens; fixed/sticky elements are the popup candidates |
| Module Loading | `manifest.json` js array ordering | Avoids build step; Manifest V3 content scripts don't support ES modules |
| Cache Scope | Per domain | Same site = same popup structure; avoids redundant LLM calls |
| Timing | `document_idle` + MutationObserver (15s) | Catches both early-rendered and script-injected popups |
| Tech Stack | Vanilla JS + HTML/CSS | Zero dependencies, no build step, smallest bundle |
| UI | Settings page only | No toolbar popup UI — extension runs silently |
| Overlay Handling | Remove popup + restore scrolling | Also remove backdrop divs and restore body overflow |
| Whitelist/Blacklist | Skipped for v1 | Keep scope minimal |

---

## File Structure

```
popup-blocker/
├── manifest.json              # Manifest V3 config
├── background.js              # Service worker: LLM API calls, cache management, messaging
├── content.js                 # Content script: orchestrates detection + removal
├── modules/
│   ├── heuristics.js          # Known popup selector database
│   ├── overlay-detector.js    # Finds fixed/sticky overlay candidate elements
│   ├── dom-extractor.js       # Prunes candidate elements to lightweight skeletons
│   └── cleanup.js             # Removes elements, backdrops, restores scroll
├── options/
│   ├── options.html           # Settings page
│   ├── options.js             # Settings logic
│   └── options.css            # Settings styles
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## Implementation Phases

### Phase A: Project Scaffold

**Step 1** — Create `manifest.json` (Manifest V3)
- Permissions: `activeTab`, `storage`, `scripting`
- Host permissions: `<all_urls>` (needs to run on every page)
- Content script: modules + `content.js` injected on all URLs at `document_idle`
- Background: service worker `background.js`
- Options page: `options/options.html`
- CSP: restrict to self, connect-src for `api.openai.com`

**Step 2** — Create placeholder icon PNGs (simple shield icon)

---

### Phase B: Heuristic Detection Engine

> Instant, free — handles ~80% of sites

**Step 3** — Build `modules/heuristics.js`

A curated database of known selectors:

- **By ID**: `#onetrust-banner-sdk`, `#CybotCookiebotDialog`, `#cookie-law-info-bar`, `#gdpr-consent-tool-wrapper`, `#cookie-notice`, `#cc-main`, `#truste-consent-track`, `#evidon-barrier-wrapper`, `#usercentrics-root`, etc.
- **By class**: `.cookie-banner`, `.consent-banner`, `.cc-window`, `.cmp-container`, `.privacy-popup`, `.gdpr-banner`, `.qc-cmp2-container`, etc.
- **By attribute**: `[data-cookieconsent]`, `[aria-label*="cookie" i]`, `[aria-label*="consent" i]`, `[role="dialog"][class*="cookie" i]`

Exports `findByHeuristic()` → queries all selectors, returns matched elements.

**Step 4** — Build `modules/cleanup.js`

Removal + scroll restoration:
- `removeElement(el)` — removes element from DOM
- `removeBackdrop(el)` — finds sibling/adjacent overlay divs (full-viewport, semi-transparent background, high z-index) and removes them
- `restoreScrolling()` — removes `overflow: hidden` / `overflow-y: hidden` from `<body>` and `<html>`; also removes `position: fixed` on body (some CMPs do this)
- `cleanupPopup(selector)` — orchestrates all three

---

### Phase C: Overlay Detection + DOM Extraction

> LLM fallback path — for sites not matched by heuristics

**Step 5** — Build `modules/overlay-detector.js`

`findOverlayCandidates()` scans all elements, returns those with:
- `position: fixed` or `position: sticky` (via `getComputedStyle`)
- `z-index > 100` (threshold tunable)
- Covers > 10% of viewport area OR is a narrow bar spanning full width

Filters out likely navigation: elements at very top with height < 80px AND no privacy-related text.

**Step 6** — Build `modules/dom-extractor.js`

`extractSkeleton(element)` builds a lightweight JSON per candidate:
```json
{
  "tag": "div",
  "id": "cookie-popup",
  "classes": ["modal", "overlay"],
  "textPreview": "We use cookies to improve your experience...",
  "childCount": 5,
  "position": "fixed",
  "zIndex": 9999,
  "rect": { "width": 400, "height": 300, "top": 200, "left": 100 },
  "children": [
    { "tag": "p", "id": "", "classes": [], "textPreview": "This website uses cookies..." }
  ]
}
```

`buildPromptPayload(candidates[])` assembles all skeletons into a single JSON array with element indices. Target: under ~2000 tokens.

---

### Phase D: LLM Integration

**Step 7** — Build LLM messaging in `background.js`

- Listens for `chrome.runtime.onMessage` with type `"llm-detect"`
- Calls OpenAI Chat Completions API: `POST https://api.openai.com/v1/chat/completions`
- **System prompt**: *"You are a DOM analyzer. Given DOM element skeletons from a webpage, identify which is a cookie/data privacy consent popup. Respond ONLY with JSON: `{found: bool, index: number, selector: string, backdrop_hint: string|null}`"*
- **User prompt**: the extracted skeletons array
- Model: user-configured (default `gpt-4o-mini` for speed + cost)
- Temperature: `0` (deterministic)
- max_tokens: `150`

**Step 8** — Parse LLM response, validate JSON structure, send result back to content script via message response.

---

### Phase E: Caching

**Step 9** — Build caching logic in `background.js`

- **Key**: domain (e.g. `example.com`)
- **Value**: `{ selector, backdropSelector, timestamp, hitCount }`
- **Storage**: `chrome.storage.local`
- On cache hit → content script receives selector immediately, no LLM call
- TTL: 30 days (configurable in options)
- Message types: `"cache-get"`, `"cache-set"`, `"cache-clear"`

---

### Phase F: Content Script Orchestration

**Step 10** — Build `content.js`

**On inject (document_idle):**
1. Ask background for cached selector for current domain
2. If cache hit → `cleanupPopup(selector)` → **done**
3. If cache miss → run `findByHeuristic()`:
   - If found → `cleanupPopup(heuristicSelector)` → cache it → **done**
   - If not found → run `findOverlayCandidates()` + `extractSkeleton()` → send to background for LLM
   - On LLM response → `cleanupPopup(selector)` → cache it

**MutationObserver:**
- Observe `document.body` for `childList` + `subtree` additions
- Debounce: 500ms after last mutation
- On trigger: re-run detection flow (skip if already processed)
- Auto-disconnect after 15 seconds (most popups appear within that window)

---

### Phase G: Options Page

**Step 11** — Build `options/options.html` + `options.js` + `options.css`

- **API Key**: password input field, saved to `chrome.storage.local`
- **Model selector**: dropdown — `gpt-4o-mini` (default, recommended), `gpt-4o`, `gpt-4-turbo`
- **Cache stats**: show number of cached domains, total popups blocked (counter in storage)
- **Clear cache** button
- **Status indicator**: green/red dot showing if API key is configured
- Clean minimal design, no framework needed

---

### Phase H: Polish & Edge Cases

**Step 12** — Handle edge cases:
- **No API key**: skip LLM path, heuristics only, show badge warning
- **LLM API error** (rate limit, auth failure): log, skip gracefully, don't break page
- **Multiple popups**: handle array of results on same page
- **Shadow DOM**: check common CMP shadow roots (e.g. `#usercentrics-root` uses shadow DOM) — use `element.shadowRoot?.querySelector()`
- **iframes**: some CMPs inject via iframe — detect and remove the iframe container

**Step 13** — Add extension icon badge:
- Green badge with count when popup removed
- Gray when no popup found
- Red `"!"` when API key not configured

---

## Detection Flow Diagram

```
Page Load (document_idle)
    │
    ├── Check domain cache ──── HIT ──→ cleanupPopup(cached selector) ──→ DONE
    │                                                                        │
    │                                                                   Update badge
    │
    └── MISS
         │
         ├── Run heuristics ──── MATCH ──→ cleanupPopup(selector) ──→ Cache + DONE
         │
         └── NO MATCH
              │
              ├── Find overlay candidates (fixed/sticky, high z-index)
              ├── Extract DOM skeletons (lightweight JSON)
              ├── Send to background → OpenAI API call
              │
              └── LLM Response
                   │
                   ├── found: true ──→ cleanupPopup(selector) ──→ Cache + DONE
                   └── found: false ──→ DONE (no popup detected)


MutationObserver (parallel, 15s window)
    │
    ├── New nodes added to DOM
    ├── Debounce 500ms
    └── Re-run detection flow (skip if already processed)
```

---

## Verification Checklist

| # | Test | Expected Result |
|---|------|-----------------|
| 1 | Load unpacked in `chrome://extensions` | No manifest errors |
| 2 | Visit known CMP sites (OneTrust, Cookiebot demos) | Popup vanishes instantly (heuristic match) |
| 3 | Visit site with uncommon popup | LLM call fires, popup removed |
| 4 | Revisit LLM-detected site | No LLM call (cache hit), popup still removed |
| 5 | Visit EU news site with scroll-locking popup | Page becomes scrollable after removal |
| 6 | Open options page, save API key + model | Settings persist after browser restart |
| 7 | Set invalid API key, visit LLM-requiring site | No console errors, page not broken |
| 8 | Visit SPA with late-injected popup | MutationObserver catches and removes it |
| 9 | Run Lighthouse with extension enabled | No meaningful performance regression |

---

## Future Considerations

1. **Custom endpoint field** — Support Ollama / LM Studio for fully offline operation
2. **Community selector list** — Crowdsourced heuristic database (similar to uBlock filter lists)
3. **Per-site whitelist** — Allow users to disable extension on specific domains
4. **Auto-accept mode** — Instead of removing, click "Accept All" button (for sites that require consent to function)
5. **Telemetry opt-in** — Anonymous reporting of which selectors worked, to improve the heuristic database
