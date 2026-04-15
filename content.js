// Content script — Orchestrates popup detection and dismissal via button clicks
(() => {
  let hasProcessed = false;
  let blockedCount = 0;
  let debugMode = false;

  const PREFIX = '[Popup Blocker]';
  function dbg(...args) {
    if (debugMode) console.log(PREFIX, ...args);
  }
  function dbgGroup(label) {
    if (debugMode) console.group(PREFIX + ' ' + label);
  }
  function dbgGroupEnd() {
    if (debugMode) console.groupEnd();
  }

  function getDomain() {
    return window.location.hostname;
  }

  async function loadDebugSetting() {
    return new Promise((resolve) => {
      chrome.storage.local.get({ debugMode: false }, (settings) => {
        debugMode = !!settings.debugMode;
        resolve();
      });
    });
  }

  function sendMessage(message) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          console.warn('[Popup Blocker]', chrome.runtime.lastError.message);
          resolve(null);
        } else {
          resolve(response);
        }
      });
    });
  }

  function notifyBlocked(count) {
    blockedCount += count;
    sendMessage({ type: 'update-badge', badgeType: 'blocked', count: blockedCount });
  }

  async function checkCache() {
    const response = await sendMessage({ type: 'cache-get', domain: getDomain() });
    if (response?.cached && response.entry) {
      dbg('Cache hit for', getDomain(), response.entry.noPopup ? '(no-popup)' : `selector=${response.entry.selector}`);
      return response.entry;
    }
    dbg('Cache miss for', getDomain());
    return null;
  }

  async function setCache(selector) {
    dbg('Caching selector for', getDomain(), ':', selector);
    await sendMessage({
      type: 'cache-set',
      domain: getDomain(),
      selector,
      backdropSelector: null,
    });
  }

  async function setNoPopupCache() {
    dbg('Caching no-popup for', getDomain());
    await sendMessage({
      type: 'cache-set',
      domain: getDomain(),
      selector: null,
      backdropSelector: null,
    });
  }

  async function detectWithLLM(candidates) {
    dbg('Calling LLM with', candidates.length, 'candidates');
    const payload = DomExtractor.buildPromptPayload(candidates);
    const response = await sendMessage({ type: 'llm-detect', payload });

    if (response?.error) {
      dbg('LLM error:', response.error);
      console.warn('[Popup Blocker] LLM detection skipped:', response.error);
      return null;
    }

    dbg('LLM result:', JSON.stringify(response?.result));
    return response?.result || null;
  }

  // --- Shadow DOM check for common CMPs ---

  function checkShadowDOM() {
    const shadowHostSelectors = ['#usercentrics-root', '#usercentrics-cmp-ui', '#shadow-host-consent', '[data-cmp-shadow]'];
    for (const selector of shadowHostSelectors) {
      try {
        const host = document.querySelector(selector);
        if (host?.shadowRoot) {
          const banner = host.shadowRoot.querySelector(
            '[class*="banner"], [class*="consent"], [class*="cookie"], [role="dialog"]'
          );
          if (banner) return { element: banner, host, shadow: true, selector };
        }
      } catch (e) { /* skip */ }
    }
    return null;
  }

  // --- Attempt to dismiss a popup element by clicking its buttons ---

  function isIframeBasedCMP(element) {
    if (!element) return false;
    const iframe = element.querySelector('iframe');
    if (!iframe) return false;
    // Check if the container has no direct clickable buttons but has an iframe
    const directClickables = element.querySelectorAll('button, a[href], [role="button"], input[type="button"], input[type="submit"]');
    const hasOnlyIframe = directClickables.length === 0;
    return hasOnlyIframe;
  }

  function tryDismissIframeCMP(element) {
    const iframe = element.querySelector('iframe');
    if (!iframe) return false;

    // Try to access same-origin iframe content
    try {
      const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
      if (iframeDoc) {
        dbg('Iframe is same-origin, searching for buttons inside');
        const result = ButtonClicker.dismissPopup(iframeDoc.body || iframeDoc.documentElement);
        if (result.clicked) {
          dbg('Clicked iframe button:', `"${result.text}"`, `(${result.type})`);
          return true;
        }
      }
    } catch (e) {
      // Cross-origin iframe — cannot access content
      dbg('Iframe is cross-origin, cannot access buttons');
    }

    // Last resort: hide the container element to dismiss the CMP
    dbg('Removing iframe-based CMP container:', element.tagName, element.id || element.className);
    element.style.display = 'none';
    // Also restore scrolling in case the CMP locked it
    PopupCleanup.restoreScrolling();
    return true;
  }

  function tryDismiss(element) {
    const result = ButtonClicker.dismissPopup(element);
    if (result.clicked) {
      dbg('ButtonClicker clicked:', `"${result.text}"`, `(${result.type})`);
      return true;
    }

    // If no buttons found, check if it's an iframe-based CMP
    if (isIframeBasedCMP(element)) {
      dbg('Detected iframe-based CMP, trying iframe dismiss');
      return tryDismissIframeCMP(element);
    }

    dbg('ButtonClicker found no suitable button in', element.tagName, element.id || element.className);
    return false;
  }

  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  const USERCENTRICS_SELECTORS = ['#usercentrics-cmp-ui', '#usercentrics-root'];

  function isUsercentricsSelector(selector) {
    if (!selector || typeof selector !== 'string') return false;
    const lower = selector.toLowerCase();
    return lower.includes('usercentrics');
  }

  function elementMentionsUsercentrics(el) {
    if (!el) return false;
    const id = (el.id || '').toLowerCase();
    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
    return id.includes('usercentrics') || cls.includes('usercentrics');
  }

  function hasVisibleUsercentricsUI(selector = null) {
    const selectors = selector ? [selector] : USERCENTRICS_SELECTORS;
    for (const sel of selectors) {
      let hosts = [];
      try {
        hosts = Array.from(document.querySelectorAll(sel));
      } catch (e) {
        hosts = [];
      }

      for (const host of hosts) {
        if (!host.shadowRoot) {
          if (isElementVisible(host)) return true;
          continue;
        }

        const shadow = host.shadowRoot;
        if (isElementVisible(host)) return true;

        const strongSignals = shadow.querySelectorAll('[role="dialog"], [aria-modal="true"], iframe, [class*="consent" i], [class*="cookie" i], [class*="cmp" i]');
        for (const node of strongSignals) {
          if (isElementVisible(node)) return true;
        }

        const actions = shadow.querySelectorAll('button, [role="button"], a[href], input[type="button"], input[type="submit"]');
        for (const action of actions) {
          if (isElementVisible(action)) return true;
        }
      }
    }
    return false;
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isPopupStillPresent({ element, selector, verificationSelectors = [] }) {
    const selectorsToCheck = [];
    if (selector) selectorsToCheck.push(selector);
    for (const sel of verificationSelectors) {
      if (sel && !selectorsToCheck.includes(sel)) selectorsToCheck.push(sel);
    }

    for (const sel of selectorsToCheck) {
      if (isUsercentricsSelector(sel) && hasVisibleUsercentricsUI(sel)) {
        return true;
      }

      let matches = [];
      try {
        matches = document.querySelectorAll(sel);
      } catch (e) {
        matches = [];
      }
      for (const match of matches) {
        if (isElementVisible(match)) return true;
      }
    }

    if (
      isUsercentricsSelector(selector) ||
      elementMentionsUsercentrics(element) ||
      elementMentionsUsercentrics(element?.getRootNode?.()?.host)
    ) {
      if (hasVisibleUsercentricsUI()) return true;
    }

    return isElementVisible(element);
  }

  function shouldSkipDismissTarget(element, reason = 'candidate') {
    if (!element) return false;

    const strongPrivacySignal = OverlayDetector.hasStrongPrivacySignal(element);
    const isConfirmation = OverlayDetector.isLikelyConfirmationDialog(element, strongPrivacySignal);
    if (!isConfirmation) return false;

    dbg(`Skipping likely confirmation dialog (${reason})`);
    return true;
  }

  async function dismissWithVerification({ element, selector = null, verificationSelectors = [], maxAttempts = 3, waitMs = 400 }) {
    if (!element) return false;
    if (shouldSkipDismissTarget(element, selector || 'direct-dismiss')) return false;
    dbgGroup(`dismissWithVerification (selector=${selector}, maxAttempts=${maxAttempts})`);

    let currentElement = element;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (!isPopupStillPresent({ element: currentElement, selector, verificationSelectors })) {
        dbg(`Attempt ${attempt}: popup already gone`);
        dbgGroupEnd();
        return true;
      }

      dbg(`Attempt ${attempt}: trying dismiss...`);
      const clicked = tryDismiss(currentElement);
      if (!clicked) {
        dbg(`Attempt ${attempt}: no button found, stopping`);
        break;
      }

      await wait(waitMs);
      if (!isPopupStillPresent({ element: currentElement, selector, verificationSelectors })) {
        dbg(`Attempt ${attempt}: popup gone after click`);
        dbgGroupEnd();
        return true;
      }
      dbg(`Attempt ${attempt}: popup still present after click`);

      if (selector) {
        const refreshed = document.querySelector(selector);
        if (refreshed) currentElement = refreshed;
      }
    }

    const gone = !isPopupStillPresent({ element: currentElement, selector, verificationSelectors });
    dbg('Final check:', gone ? 'popup gone' : 'popup still present');
    dbgGroupEnd();
    return gone;
  }

  function getLLMButtonOrder(llmResult) {
    const raw = [
      llmResult?.closeButtonIndex,
      llmResult?.denyButtonIndex,
      llmResult?.acceptButtonIndex,
    ];
    const order = [];
    for (const index of raw) {
      if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && !order.includes(index)) {
        order.push(index);
      }
    }
    return order;
  }

  async function dismissWithLLMPlan(candidate, llmResult) {
    if (!candidate?.element) return false;
    if (shouldSkipDismissTarget(candidate.element, llmResult?.selector || 'llm-plan')) return false;

    const selector = llmResult?.selector || null;
    const buttonOrder = getLLMButtonOrder(llmResult);
    let currentElement = candidate.element;

    dbgGroup(`dismissWithLLMPlan (selector=${selector}, buttonOrder=[${buttonOrder}])`);

    for (let round = 0; round < 2; round++) {
      if (!isPopupStillPresent({ element: currentElement, selector })) {
        dbg(`Round ${round}: popup already gone`);
        dbgGroupEnd();
        return true;
      }

      const clickables = DomExtractor.getVisibleClickables(currentElement);
      dbg(`Round ${round}: ${clickables.length} clickable elements, trying LLM order [${buttonOrder}]`);

      for (const buttonIndex of buttonOrder) {
        const targetButton = clickables[buttonIndex];
        if (!targetButton) {
          dbg(`  buttonIndex=${buttonIndex}: not found`);
          continue;
        }

        const btnText = (targetButton.innerText || '').trim().substring(0, 60);
        dbg(`  buttonIndex=${buttonIndex}: clicking "${btnText}"`);
        const clicked = ButtonClicker.clickElement(targetButton);
        if (!clicked) {
          dbg(`  buttonIndex=${buttonIndex}: click dispatch failed`);
          continue;
        }

        await wait(450);
        if (!isPopupStillPresent({ element: currentElement, selector })) {
          dbg(`  buttonIndex=${buttonIndex}: popup gone after click`);
          dbgGroupEnd();
          return true;
        }
        dbg(`  buttonIndex=${buttonIndex}: popup still present`);
      }

      dbg(`Round ${round}: falling back to heuristic dismiss`);
      const fallbackDismissed = await dismissWithVerification({
        element: currentElement,
        selector,
        verificationSelectors: isUsercentricsSelector(selector) ? [selector] : [],
        maxAttempts: 1,
        waitMs: 450,
      });
      if (fallbackDismissed) {
        dbgGroupEnd();
        return true;
      }

      if (selector) {
        const refreshed = document.querySelector(selector);
        if (refreshed) currentElement = refreshed;
      }
    }

    const gone = !isPopupStillPresent({ element: currentElement, selector });
    dbg('Final check:', gone ? 'popup gone' : 'popup still present');
    dbgGroupEnd();
    return gone;
  }

  // --- Main detection flow ---

  async function runDetection(trigger = 'initial') {
    if (hasProcessed) return;
    dbgGroup(`runDetection (trigger=${trigger}, domain=${getDomain()})`);

    // Step 1: Check domain cache — try the cached selector
    dbg('Step 1: Checking domain cache');
    const cached = await checkCache();
    if (cached) {
      if (cached.noPopup && trigger === 'initial') {
        dbg('No-popup cache hit, skipping detection');
        sendMessage({ type: 'update-badge', badgeType: 'none' });
        dbgGroupEnd();
        return;
      }

      if (cached.noPopup) {
        dbg('No-popup cache hit but trigger is mutation, re-running detection');
        // Fall through to heuristic/shadow/LLM steps — the mutation may have added the popup
      } else if (cached.selector && typeof cached.selector === 'string') {
        const els = document.querySelectorAll(cached.selector);
        dbg('Found', els.length, 'elements matching cached selector:', cached.selector);
        for (const el of els) {
          const dismissed = await dismissWithVerification({ element: el, selector: cached.selector });
          if (dismissed) {
            dbg('SUCCESS: dismissed via cached selector');
            hasProcessed = true;
            notifyBlocked(1);
            dbgGroupEnd();
            return;
          }
        }
      } else {
        dbg('Cached entry has no valid selector, skipping');
        sendMessage({ type: 'update-badge', badgeType: 'none' });
        dbgGroupEnd();
        return;
      }
    }

    // Step 2: Try heuristic matching
    const heuristicMatches = CookiePopupHeuristics.findByHeuristic();
    dbg('Step 2: Heuristic matching found', heuristicMatches.length, 'elements');
    for (const el of heuristicMatches) {
      const selector = CookiePopupHeuristics.getSelectorForElement(el);
      dbg('Trying heuristic match:', selector);
      const dismissed = await dismissWithVerification({ element: el, selector });
      if (dismissed) {
        dbg('SUCCESS: dismissed via heuristic match:', selector);
        hasProcessed = true;
        await setCache(selector);
        notifyBlocked(1);
        dbgGroupEnd();
        return;
      }
    }

    // Step 3: Check shadow DOM for common CMPs
    const shadowPopup = checkShadowDOM();
    dbg('Step 3: Shadow DOM check:', shadowPopup ? 'found' : 'none');
    if (shadowPopup) {
      const dismissed = await dismissWithVerification({
        element: shadowPopup.element,
        selector: shadowPopup.selector || null,
        verificationSelectors: shadowPopup.selector ? [shadowPopup.selector] : [],
      });
      if (dismissed) {
        dbg('SUCCESS: dismissed via shadow DOM');
        hasProcessed = true;
        notifyBlocked(1);
        dbgGroupEnd();
        return;
      }
    }

    // Step 4: LLM fallback — find overlay candidates
    const candidates = OverlayDetector.findOverlayCandidates();
    dbg('Step 4: Overlay candidates:', candidates.length);
    if (candidates.length === 0) {
      dbg('No candidates, caching no-popup');
      await setNoPopupCache();
      sendMessage({ type: 'update-badge', badgeType: 'none' });
      dbgGroupEnd();
      return;
    }

    // Prefer candidates with privacy-related text
    const privacyCandidates = candidates.filter(c => c.hasPrivacyText);
    const toAnalyze = privacyCandidates.length > 0 ? privacyCandidates : candidates;
    dbg('Candidates to analyze:', toAnalyze.length, `(${privacyCandidates.length} with privacy text)`);

    // Try clicking buttons in overlay candidates before calling LLM
    dbg('Step 4a: Trying direct button dismiss on candidates');
    for (const candidate of toAnalyze) {
      const dismissed = await dismissWithVerification({ element: candidate.element });
      if (dismissed) {
        dbg('SUCCESS: dismissed overlay candidate directly');
        hasProcessed = true;
        notifyBlocked(1);
        dbgGroupEnd();
        return;
      }
    }

    // If direct button search didn't work, ask LLM to identify the popup
    dbg('Step 4b: Calling LLM for identification');
    const llmResult = await detectWithLLM(toAnalyze);
    if (llmResult && !llmResult.found) {
      dbg('LLM says no popup found, caching no-popup');
      await setNoPopupCache();
      sendMessage({ type: 'update-badge', badgeType: 'none' });
      dbgGroupEnd();
      return;
    }

    if (!llmResult) {
      dbg('LLM returned no result (error or empty)');
      sendMessage({ type: 'update-badge', badgeType: 'none' });
      dbgGroupEnd();
      return;
    }

    const targetCandidate = toAnalyze[llmResult.index];
    dbg('LLM identified candidate index:', llmResult.index, 'selector:', llmResult.selector);
    if (targetCandidate) {
      const dismissed = await dismissWithLLMPlan(targetCandidate, llmResult);
      if (dismissed) {
        dbg('SUCCESS: dismissed via LLM plan');
        hasProcessed = true;
        await setCache(llmResult.selector);
        notifyBlocked(1);
        dbgGroupEnd();
        return;
      }
      dbg('FAILED: LLM plan could not dismiss popup');
    }

    sendMessage({ type: 'update-badge', badgeType: 'none' });
    dbgGroupEnd();
  }

  // --- MutationObserver for late-injected popups ---

  function setupObserver() {
    let debounceTimer = null;

    const observer = new MutationObserver((mutations) => {
      if (hasProcessed) return;

      const hasNewNodes = mutations.some(m => m.addedNodes.length > 0);
      if (!hasNewNodes) return;

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        dbg('MutationObserver triggered re-detection');
        runDetection('mutation');
      }, 500);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Auto-disconnect after 15 seconds
    setTimeout(() => {
      observer.disconnect();
      clearTimeout(debounceTimer);
    }, 15000);
  }

  // --- Init ---

  loadDebugSetting().then(() => {
    dbg('Debug mode enabled — logging all detection steps');
    runDetection();
    if (document.body) {
      setupObserver();
    } else {
      document.addEventListener('DOMContentLoaded', () => {
        setupObserver();
      });
    }
  });
})();
