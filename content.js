// Content script — Orchestrates popup detection and removal
(() => {
  let hasProcessed = false;
  let blockedCount = 0;

  function getDomain() {
    return window.location.hostname;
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
    if (response?.cached && response.entry?.selector) {
      return response.entry;
    }
    return null;
  }

  async function setCache(selector, backdropSelector) {
    await sendMessage({
      type: 'cache-set',
      domain: getDomain(),
      selector,
      backdropSelector,
    });
  }

  async function detectWithLLM(candidates) {
    const payload = DomExtractor.buildPromptPayload(candidates);
    const response = await sendMessage({ type: 'llm-detect', payload });

    if (response?.error) {
      console.warn('[Popup Blocker] LLM detection skipped:', response.error);
      return null;
    }

    return response?.result || null;
  }

  // --- Shadow DOM check for common CMPs ---

  function checkShadowDOM() {
    const shadowHostSelectors = ['#usercentrics-root', '#shadow-host-consent', '[data-cmp-shadow]'];
    for (const selector of shadowHostSelectors) {
      try {
        const host = document.querySelector(selector);
        if (host?.shadowRoot) {
          const banner = host.shadowRoot.querySelector(
            '[class*="banner"], [class*="consent"], [class*="cookie"], [role="dialog"]'
          );
          if (banner) return { element: host, shadow: true };
        }
      } catch (e) { /* skip */ }
    }
    return null;
  }

  // --- iframe CMP check ---

  function checkIframes() {
    const iframes = document.querySelectorAll('iframe');
    for (const iframe of iframes) {
      const src = (iframe.src || '').toLowerCase();
      const name = (iframe.name || '').toLowerCase();
      const id = (iframe.id || '').toLowerCase();

      const isCMP =
        src.includes('consent') || src.includes('cookie') || src.includes('gdpr') ||
        src.includes('privacy') || src.includes('cmp') || src.includes('onetrust') ||
        src.includes('cookiebot') || src.includes('didomi') || src.includes('quantcast') ||
        name.includes('consent') || name.includes('cookie') ||
        id.includes('consent') || id.includes('cookie');

      if (isCMP) {
        const style = window.getComputedStyle(iframe);
        const zIndex = parseInt(style.zIndex, 10) || 0;
        const position = style.position;

        if (position === 'fixed' || position === 'absolute' || zIndex > 100) {
          return iframe;
        }
        if (iframe.parentElement) {
          const parentStyle = window.getComputedStyle(iframe.parentElement);
          if (parentStyle.position === 'fixed' || parseInt(parentStyle.zIndex, 10) > 100) {
            return iframe.parentElement;
          }
        }
      }
    }
    return null;
  }

  // --- Main detection flow ---

  async function runDetection() {
    if (hasProcessed) return;

    // Step 1: Check domain cache
    const cached = await checkCache();
    if (cached) {
      const removed = PopupCleanup.cleanupPopup(cached.selector);
      if (cached.backdropSelector) {
        try {
          document.querySelectorAll(cached.backdropSelector).forEach(el => {
            PopupCleanup.removeElement(el);
          });
        } catch (e) { /* skip */ }
      }
      if (removed > 0) {
        hasProcessed = true;
        notifyBlocked(removed);
        return;
      }
    }

    // Step 2: Try heuristic matching
    const heuristicMatches = CookiePopupHeuristics.findByHeuristic();
    if (heuristicMatches.length > 0) {
      const selector = CookiePopupHeuristics.getSelectorForElement(heuristicMatches[0]);
      const removed = PopupCleanup.cleanupPopup(heuristicMatches);
      if (removed > 0) {
        hasProcessed = true;
        await setCache(selector, null);
        notifyBlocked(removed);
        return;
      }
    }

    // Step 3: Check shadow DOM for common CMPs
    const shadowPopup = checkShadowDOM();
    if (shadowPopup) {
      const removed = PopupCleanup.cleanupPopup(shadowPopup.element);
      if (removed > 0) {
        hasProcessed = true;
        notifyBlocked(removed);
        return;
      }
    }

    // Step 4: Check iframes
    const iframePopup = checkIframes();
    if (iframePopup) {
      PopupCleanup.removeElement(iframePopup);
      PopupCleanup.restoreScrolling();
      hasProcessed = true;
      notifyBlocked(1);
      return;
    }

    // Step 5: LLM fallback — find overlay candidates
    const candidates = OverlayDetector.findOverlayCandidates();
    if (candidates.length === 0) {
      sendMessage({ type: 'update-badge', badgeType: 'none' });
      return;
    }

    // Prefer candidates with privacy-related text
    const privacyCandidates = candidates.filter(c => c.hasPrivacyText);
    const toAnalyze = privacyCandidates.length > 0 ? privacyCandidates : candidates;

    const llmResult = await detectWithLLM(toAnalyze);
    if (!llmResult || !llmResult.found) {
      sendMessage({ type: 'update-badge', badgeType: 'none' });
      return;
    }

    const targetCandidate = toAnalyze[llmResult.index];
    if (targetCandidate) {
      const removed = PopupCleanup.cleanupPopup(targetCandidate.element);
      if (llmResult.backdrop_hint) {
        try {
          document.querySelectorAll(llmResult.backdrop_hint).forEach(el => {
            PopupCleanup.removeElement(el);
          });
        } catch (e) { /* skip */ }
      }
      if (removed > 0) {
        hasProcessed = true;
        await setCache(llmResult.selector, llmResult.backdrop_hint);
        notifyBlocked(removed);
      }
    }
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
        runDetection();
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

  runDetection();
  if (document.body) {
    setupObserver();
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      setupObserver();
    });
  }
})();
