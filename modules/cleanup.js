// DOM cleanup: element removal, backdrop removal, scroll restoration
const PopupCleanup = (() => {

  function removeElement(el) {
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
      return true;
    }
    return false;
  }

  function isBackdropElement(el) {
    const style = window.getComputedStyle(el);
    const position = style.position;
    const zIndex = parseInt(style.zIndex, 10) || 0;
    const opacity = parseFloat(style.opacity);
    const bgColor = style.backgroundColor;

    if (position !== 'fixed' && position !== 'absolute') return false;

    const rect = el.getBoundingClientRect();
    const viewportCoverage = (rect.width * rect.height) / (window.innerWidth * window.innerHeight);
    if (viewportCoverage < 0.5) return false;

    const isSemiTransparent = bgColor.includes('rgba') && !bgColor.includes('rgba(0, 0, 0, 0)');
    const isHighZIndex = zIndex > 100;
    const isLowOpacity = opacity < 1 && opacity > 0;

    return (isSemiTransparent || isLowOpacity) && isHighZIndex;
  }

  function removeBackdrop(el) {
    const removedBackdrops = [];

    // Check siblings
    if (el && el.parentNode) {
      const siblings = Array.from(el.parentNode.children);
      for (const sibling of siblings) {
        if (sibling === el) continue;
        if (isBackdropElement(sibling)) {
          removeElement(sibling);
          removedBackdrops.push(sibling);
        }
      }
    }

    // Check common backdrop selectors
    const backdropSelectors = [
      '.modal-backdrop',
      '.overlay-backdrop',
      '.cookie-overlay',
      '.consent-overlay',
      '.cc-overlay',
      '[class*="backdrop"]',
      '.cmp-overlay',
    ];

    for (const selector of backdropSelectors) {
      try {
        document.querySelectorAll(selector).forEach(backdrop => {
          if (!removedBackdrops.includes(backdrop)) {
            removeElement(backdrop);
            removedBackdrops.push(backdrop);
          }
        });
      } catch (e) { /* skip */ }
    }

    return removedBackdrops.length;
  }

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

  function cleanupPopup(selectorOrElement) {
    let elements;
    if (typeof selectorOrElement === 'string') {
      elements = Array.from(document.querySelectorAll(selectorOrElement));
    } else if (selectorOrElement instanceof Element) {
      elements = [selectorOrElement];
    } else if (Array.isArray(selectorOrElement)) {
      elements = selectorOrElement;
    } else {
      return 0;
    }

    let removed = 0;
    for (const el of elements) {
      removeBackdrop(el);
      if (removeElement(el)) removed++;
    }
    restoreScrolling();
    return removed;
  }

  return { removeElement, removeBackdrop, restoreScrolling, cleanupPopup, isBackdropElement };
})();
