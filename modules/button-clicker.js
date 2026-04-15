// Finds and clicks dismiss buttons inside popup elements instead of removing them.
// Priority: Close/Dismiss > Deny/Reject All > Accept/Allow All
const ButtonClicker = (() => {

  // --- Button text patterns (matched against trimmed, lowercased innerText) ---

  const CLOSE_PATTERNS = [
    /^x$/,
    /^×$/,
    /^✕$/,
    /^✖$/,
    /^close$/,
    /^dismiss$/,
    /^close\s*banner$/i,
    /^close\s*dialog$/i,
    /^no\s*thanks$/,
    /^not?\s*now$/,
    /^later$/,
    /^maybe\s*later$/,
    /^continue\s*without\s*accepting$/,
    /^continue\s*without$/,
  ];

  const DENY_PATTERNS = [
    /^deny\s*all$/,
    /^reject\s*all$/,
    /^decline\s*all$/,
    /^refuse\s*all$/,
    /^deny$/,
    /^reject$/,
    /^decline$/,
    /^refuse$/,
    /^opt[\s-]*out$/,
    /^only\s*necessary$/,
    /^necessary\s*only$/,
    /^only\s*essential$/,
    /^essential\s*only$/,
    /^use\s*necessary\s*cookies?\s*only$/,
    /^only\s*required$/,
    /^manage\s*preferences$/,
    /^do\s*not\s*(accept|consent|agree)$/,
    /^save\s*(and\s*close|preferences|settings)$/,
    /^reject\s*and\s*close$/,
    /^disagree$/,
    /^no,?\s*thanks$/,
    /^alle\s*ablehnen$/,              // German: deny all
    /^nur\s*erforderliche(\s*cookies?)?$/,  // German: only necessary (cookies)
    /^nur\s*notwendige(\s*cookies?)?$/,     // German: only required (cookies)
    /^tout\s*refuser$/,               // French: refuse all
    /^rechazar\s*todo$/,              // Spanish: reject all
    /^rifiuta\s*tutto$/,             // Italian: reject all
    /^alles\s*weigeren$/,            // Dutch: deny all
  ];

  const ACCEPT_PATTERNS = [
    /^accept\s*all$/,
    /^accept$/,
    /^agree$/,
    /^allow\s*all$/,
    /^allow$/,
    /^i\s*agree$/,
    /^i\s*accept$/,
    /^i\s*understand$/,
    /^got\s*it$/,
    /^ok$/,
    /^okay$/,
    /^yes,?\s*i\s*agree$/,
    /^consent$/,
    /^continue$/,
    /^accept\s*cookies?$/,
    /^accept\s*all\s*cookies?$/,
    /^allow\s*cookies?$/,
    /^allow\s*all\s*cookies?$/,
    /^agree\s*and\s*continue$/,
    /^accept\s*and\s*continue$/,
    /^alle(s)?\s*akzeptieren$/,        // German: accept all
    /^alles\s*zulassen$/,              // German: allow all
    /^tout\s*accepter$/,              // French: accept all
    /^aceptar\s*todo$/,              // Spanish: accept all
    /^accetta\s*tutto$/,             // Italian: accept all
    /^alles\s*accepteren$/,          // Dutch: accept all
  ];

  // --- Aria / attribute patterns ---

  const CLOSE_ARIA_PATTERNS = [
    /close/i, /dismiss/i, /shut/i,
  ];

  const DENY_ARIA_PATTERNS = [
    /reject/i, /deny/i, /decline/i, /refuse/i, /opt[\s-]*out/i, /necessary\s*only/i,
  ];

  const ACCEPT_ARIA_PATTERNS = [
    /accept/i, /agree/i, /allow/i, /consent/i, /confirm/i,
  ];

  // --- Class / ID patterns ---

  const CLOSE_CLASS_PATTERNS = [
    /close/i, /dismiss/i, /cls-btn/i,
  ];

  const DENY_CLASS_PATTERNS = [
    /reject/i, /deny/i, /decline/i, /refuse/i, /opt-?out/i, /necessary/i, /essential/i,
  ];

  const ACCEPT_CLASS_PATTERNS = [
    /accept/i, /agree/i, /allow/i, /consent/i, /confirm/i, /approve/i,
  ];

  // --- Helpers ---

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function collectSearchRoots(container) {
    const roots = [container];
    const seen = new Set([container]);

    if (container.shadowRoot && !seen.has(container.shadowRoot)) {
      roots.push(container.shadowRoot);
      seen.add(container.shadowRoot);
    }

    const descendants = container.querySelectorAll('*');
    descendants.forEach((node) => {
      if (node.shadowRoot && !seen.has(node.shadowRoot)) {
        roots.push(node.shadowRoot);
        seen.add(node.shadowRoot);
      }
    });

    return roots;
  }

  function getClickableElements(container) {
    const selectors = 'button, a, [role="button"], input[type="button"], input[type="submit"], [tabindex], [onclick]';
    const roots = collectSearchRoots(container);
    const clickables = [];
    const seen = new Set();

    roots.forEach((root) => {
      Array.from(root.querySelectorAll(selectors)).forEach((el) => {
        if (seen.has(el)) return;
        if (isElementVisible(el)) {
          clickables.push(el);
          seen.add(el);
        }
      });
    });

    return clickables;
  }

  function getButtonText(el) {
    // Prefer direct text content, fall back to innerText
    let text = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.textContent;
      }
    }
    text = text.trim();
    if (!text) {
      text = (el.innerText || el.textContent || '').trim();
    }
    // Collapse whitespace
    return text.replace(/\s+/g, ' ').substring(0, 100).toLowerCase();
  }

  function getAriaLabel(el) {
    return (el.getAttribute('aria-label') || '').toLowerCase();
  }

  function getTitle(el) {
    return (el.getAttribute('title') || '').toLowerCase();
  }

  function getClassAndId(el) {
    const cls = typeof el.className === 'string' ? el.className : '';
    return cls + ' ' + (el.id || '');
  }

  function matchesAnyPattern(text, patterns) {
    return patterns.some(p => p.test(text));
  }

  function scoreButton(el, textPatterns, ariaPatterns, classPatterns) {
    const text = getButtonText(el);
    const aria = getAriaLabel(el);
    const title = getTitle(el);
    const classId = getClassAndId(el);

    let score = 0;

    if (matchesAnyPattern(text, textPatterns)) score += 10;
    if (matchesAnyPattern(aria, ariaPatterns)) score += 8;
    if (matchesAnyPattern(title, ariaPatterns)) score += 6;
    if (matchesAnyPattern(classId, classPatterns)) score += 4;

    // Bonus: actual <button> or <a> tag
    const tag = el.tagName.toLowerCase();
    if (tag === 'button') score += 1;
    if (tag === 'a') score += 0.5;

    return score;
  }

  // --- Main API ---

  /**
   * Given a popup container element, find the best button to click.
   * Returns { element, type, text } or null if nothing found.
   * type: 'close' | 'deny' | 'accept'
   */
  function findBestButton(container) {
    if (!container) return null;

    const clickables = getClickableElements(container);
    if (clickables.length === 0) return null;

    let bestClose = null, bestCloseScore = 0;
    let bestDeny = null, bestDenyScore = 0;
    let bestAccept = null, bestAcceptScore = 0;

    for (const el of clickables) {
      const closeScore = scoreButton(el, CLOSE_PATTERNS, CLOSE_ARIA_PATTERNS, CLOSE_CLASS_PATTERNS);
      if (closeScore > bestCloseScore) {
        bestCloseScore = closeScore;
        bestClose = el;
      }

      const denyScore = scoreButton(el, DENY_PATTERNS, DENY_ARIA_PATTERNS, DENY_CLASS_PATTERNS);
      if (denyScore > bestDenyScore) {
        bestDenyScore = denyScore;
        bestDeny = el;
      }

      const acceptScore = scoreButton(el, ACCEPT_PATTERNS, ACCEPT_ARIA_PATTERNS, ACCEPT_CLASS_PATTERNS);
      if (acceptScore > bestAcceptScore) {
        bestAcceptScore = acceptScore;
        bestAccept = el;
      }
    }

    // Priority: deny > close > accept
    // Deny is preferred because it minimizes tracking.
    // Close is second because it dismisses without consenting.
    // Accept is last resort.
    if (bestDeny && bestDenyScore >= 4) {
      return { element: bestDeny, type: 'deny', text: getButtonText(bestDeny) };
    }
    if (bestClose && bestCloseScore >= 4) {
      return { element: bestClose, type: 'close', text: getButtonText(bestClose) };
    }
    if (bestAccept && bestAcceptScore >= 4) {
      return { element: bestAccept, type: 'accept', text: getButtonText(bestAccept) };
    }

    return null;
  }

  /**
   * Click the given element with a realistic dispatch sequence.
   */
  function clickElement(el) {
    if (!el) return false;
    try {
      try {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      } catch (e) {
        // Some elements do not support scrollIntoView options.
        try { el.scrollIntoView(); } catch (_) { /* ignore */ }
      }

      let succeeded = false;
      try {
        el.focus({ preventScroll: true });
      } catch (e) {
        try { el.focus(); } catch (_) { /* ignore */ }
      }

      const rect = el.getBoundingClientRect();
      const eventInit = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: Math.max(0, Math.floor(rect.left + Math.min(rect.width / 2, 10))),
        clientY: Math.max(0, Math.floor(rect.top + Math.min(rect.height / 2, 10))),
        button: 0,
      };

      try {
        if (typeof PointerEvent !== 'undefined') {
          el.dispatchEvent(new PointerEvent('pointerdown', eventInit));
        }
        el.dispatchEvent(new MouseEvent('mousedown', eventInit));
        if (typeof PointerEvent !== 'undefined') {
          el.dispatchEvent(new PointerEvent('pointerup', eventInit));
        }
        el.dispatchEvent(new MouseEvent('mouseup', eventInit));
        el.dispatchEvent(new MouseEvent('click', eventInit));
        succeeded = true;
      } catch (e) {
        // Continue to native click fallback.
      }

      try {
        if (typeof el.click === 'function') {
          el.click();
          succeeded = true;
        }
      } catch (e) {
        // Keep the dispatch result.
      }

      return succeeded;
    } catch (e) {
      console.warn('[Popup Blocker] Click failed:', e);
      return false;
    }
  }

  /**
   * Find the best button inside a popup and click it.
   * Returns { clicked: true, type, text } or { clicked: false }.
   */
  function dismissPopup(container) {
    const match = findBestButton(container);
    if (!match) return { clicked: false };

    const clicked = clickElement(match.element);
    if (clicked) {
      console.log(`[Popup Blocker] Clicked "${match.text}" (${match.type})`);
    }
    return { clicked, type: match.type, text: match.text };
  }

  return { findBestButton, clickElement, dismissPopup };
})();
