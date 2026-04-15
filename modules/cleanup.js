// DOM cleanup: button clicking, scroll restoration, post-dismiss monitoring
const PopupCleanup = (() => {

  function restoreScrolling() {
    const targets = [document.body, document.documentElement];
    for (const target of targets) {
      if (!target) continue;
      const style = target.style;
      if (style.overflow === 'hidden' || style.overflowY === 'hidden') {
        style.overflow = '';
        style.overflowY = '';
      }
      if (style.position === 'fixed') {
        const scrollY = Math.abs(parseInt(style.top, 10) || 0);
        style.position = '';
        style.top = '';
        style.width = '';
        window.scrollTo(0, scrollY);
      }
    }
    document.body.classList.remove(
      'no-scroll', 'modal-open', 'overflow-hidden',
      'cookie-modal-open', 'consent-open', 'noscroll'
    );
  }

  /**
   * After clicking a dismiss button, watch for the popup to disappear
   * and then restore scrolling once it does.
   */
  function watchForRemoval(el, timeout = 3000) {
    const check = () => {
      if (!el.isConnected) {
        restoreScrolling();
        return;
      }
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
        restoreScrolling();
        return;
      }
    };

    // Check periodically — the site's own JS will handle removal/hiding
    const interval = setInterval(check, 200);
    setTimeout(() => {
      clearInterval(interval);
      // Final attempt to restore scrolling regardless
      restoreScrolling();
    }, timeout);

    // Also restore immediately in case clicking was enough
    setTimeout(restoreScrolling, 100);
  }

  /**
   * Try to dismiss a popup by finding and clicking the best button inside it.
   * Returns { dismissed: true/false, type, text }.
   */
  function dismissPopup(selectorOrElement) {
    let elements;
    if (typeof selectorOrElement === 'string') {
      elements = Array.from(document.querySelectorAll(selectorOrElement));
    } else if (selectorOrElement instanceof Element) {
      elements = [selectorOrElement];
    } else if (Array.isArray(selectorOrElement)) {
      elements = selectorOrElement;
    } else {
      return { dismissed: false };
    }

    for (const el of elements) {
      const result = ButtonClicker.dismissPopup(el);
      if (result.clicked) {
        watchForRemoval(el);
        return { dismissed: true, type: result.type, text: result.text };
      }
    }

    return { dismissed: false };
  }

  return { restoreScrolling, dismissPopup, watchForRemoval };
})();
