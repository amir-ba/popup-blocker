// Finds overlay candidate elements for LLM analysis
const OverlayDetector = (() => {
  const Z_INDEX_THRESHOLD = 100;
  const Z_INDEX_THRESHOLD_PRIVACY = 1; // Lower bar when privacy text is present
  const VIEWPORT_COVERAGE_MIN = 0.1;
  const VIEWPORT_COVERAGE_MIN_PRIVACY = 0.02; // Smaller popups count if privacy text
  const VIEWPORT_COVERAGE_MIN_CLASSID = 0.01; // Tiny bar still counts if class/id matches
  const NAV_HEIGHT_MAX = 80;

  const PRIVACY_KEYWORDS = [
    'cookie', 'cookies', 'consent', 'privacy', 'gdpr', 'data protection',
    'tracking', 'third party', 'analytics', 'advertising',
    'legitimate interest', 'manage cookies', 'cookie policy',
    'privacy policy', 'necessary cookies', 'functional cookies',
    'cookie settings', 'cookie preferences', 'datenschutz',
    'einwilligung', 'rechazar todo', 'aceptar todo',
    'tout refuser', 'tout accepter',
  ];

  const ACTION_ONLY_KEYWORDS = [
    'accept all', 'reject all', 'allow all', 'agree', 'accept',
    'preferences', 'manage preferences', 'customize', 'customise',
    'save preferences', 'continue without accepting',
  ];

  const EXPLICIT_PRIVACY_ATTRIBUTE_SELECTORS = [
    '[data-cookieconsent]',
    '[data-cookie-banner]',
    '[data-cookie-notice]',
    '[aria-label*="cookie" i]',
    '[aria-label*="consent" i]',
    '[aria-label*="privacy" i]',
    '[aria-label*="gdpr" i]',
    '[data-testid*="cookie" i]',
    '[data-testid*="consent" i]',
  ];

  const PRIVACY_SELECTORS = [
    '[aria-modal="true"]',
    '[role="dialog"][aria-label*="cookie" i]',
    '[role="dialog"][aria-label*="consent" i]',
    '[role="dialog"][aria-label*="privacy" i]',
    '[role="alertdialog"][aria-label*="cookie" i]',
    '[role="alertdialog"][aria-label*="consent" i]',
    '[role="alertdialog"][aria-label*="privacy" i]',
  ];

  const PRIVACY_CLASS_ID_PATTERNS = [
    /cookie/i, /consent/i, /gdpr/i, /privacy/i, /cmp/i,
    /datenschutz/i, /cc[-_]?banner/i, /cc[-_]?window/i,
  ];

  const CONFIRMATION_KEYWORDS = [
    'are you sure', 'confirmation', 'confirm', 'cancel', 'delete',
    'remove', 'discard', 'unsaved', 'submit', 'save changes',
    'leave this page', 'logout', 'log out', 'sign out',
    'purchase', 'payment', 'checkout', 'order', 'proceed',
  ];

  function hasPrivacyText(el) {
    const text = (el.textContent || '').toLowerCase().substring(0, 2000);
    const hasStrongKeyword = PRIVACY_KEYWORDS.some(keyword => text.includes(keyword));
    if (hasStrongKeyword) return true;

    const hasActionKeyword = ACTION_ONLY_KEYWORDS.some(keyword => text.includes(keyword));
    if (!hasActionKeyword) return false;

    return /cookie|consent|privacy|gdpr|tracking|analytics|advertising/i.test(text);
  }

  function matchesPrivacySelector(el) {
    return PRIVACY_SELECTORS.some(sel => {
      try { return el.matches(sel); } catch (e) { return false; }
    });
  }

  function hasExplicitPrivacyAttributes(el) {
    return EXPLICIT_PRIVACY_ATTRIBUTE_SELECTORS.some(sel => {
      try { return el.matches(sel); } catch (e) { return false; }
    });
  }

  function hasPrivacyClassOrId(el) {
    const classStr = typeof el.className === 'string' ? el.className : '';
    const idStr = el.id || '';
    const combined = classStr + ' ' + idStr;
    return PRIVACY_CLASS_ID_PATTERNS.some(p => p.test(combined));
  }

  function isLikelyConfirmationDialog(el, hasStrongPrivacySignal = false) {
    if (!el || hasStrongPrivacySignal) return false;

    const text = (el.textContent || '').toLowerCase().substring(0, 1200);
    if (!CONFIRMATION_KEYWORDS.some(keyword => text.includes(keyword))) return false;

    const buttons = Array.from(el.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"], a[href]'));
    const buttonText = buttons
      .map(btn => ((btn.innerText || btn.textContent || btn.getAttribute('aria-label') || '').trim().toLowerCase()))
      .join(' ');

    const hasConfirmFlowButtons = /confirm|cancel|delete|remove|discard|save|submit|continue|yes|no/.test(buttonText);
    return hasConfirmFlowButtons;
  }

  function hasStrongPrivacySignal(el) {
    if (!el) return false;

    const privacyText = hasPrivacyText(el);
    const privacyAttributes = hasExplicitPrivacyAttributes(el);
    const privacyClass = hasPrivacyClassOrId(el);
    const privacyRole = matchesPrivacySelector(el);
    const hasIframeCMP = (privacyRole || privacyAttributes || privacyClass) && el.querySelector('iframe') && el.children.length <= 2;

    return privacyText || privacyAttributes || privacyClass || hasIframeCMP;
  }

  function findOverlayCandidates() {
    const candidates = [];
    const seen = new Set();
    const skipTags = new Set(['script', 'style', 'link', 'meta', 'head', 'noscript', 'br', 'hr']);
    const allElements = document.querySelectorAll('*');

    for (const el of allElements) {
      if (el === document.body || el === document.documentElement) continue;
      if (skipTags.has(el.tagName.toLowerCase())) continue;

      const style = window.getComputedStyle(el);
      const position = style.position;
      const isOverlay = position === 'fixed' || position === 'sticky';
      const isAbsolute = position === 'absolute';
      const isOther = position === 'relative' || position === 'static' || position === '';

      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      const zIndex = parseInt(style.zIndex, 10) || 0;
      const viewportArea = window.innerWidth * window.innerHeight;
      const elementArea = rect.width * rect.height;
      const coverage = elementArea / viewportArea;
      const isFullWidth = rect.width >= window.innerWidth * 0.9;
      const privacyText = hasPrivacyText(el);
      const privacyRole = matchesPrivacySelector(el);
      const privacyAttributes = hasExplicitPrivacyAttributes(el);
      const privacyClass = hasPrivacyClassOrId(el);
      const strongPrivacySignal = hasStrongPrivacySignal(el);
      const hasAnyPrivacySignal = strongPrivacySignal || privacyRole;

      if (isLikelyConfirmationDialog(el, strongPrivacySignal)) continue;

      // For relative/static elements: tiered privacy signal requirement
      if (isOther) {
        // Tier 1: explicit privacy attributes or role with strong privacy text/class
        // Tier 2: class/id match + privacy text
        // Tier 3: class/id match alone — weaker, needs larger size
        const tier1 = privacyAttributes || (privacyRole && strongPrivacySignal);
        const tier2 = privacyClass && privacyText;
        const tier3 = privacyClass;
        if (!tier1 && !tier2 && !tier3) continue;
        const minCov = (tier1 || tier2) ? VIEWPORT_COVERAGE_MIN_CLASSID : VIEWPORT_COVERAGE_MIN_PRIVACY;
        if (coverage < minCov && !isFullWidth) continue;
      }

      // For absolute-positioned elements: require at least one privacy signal
      if (isAbsolute && !strongPrivacySignal) continue;

      // For fixed/sticky without privacy: apply strict thresholds
      if (isOverlay && !strongPrivacySignal) {
        if (zIndex <= Z_INDEX_THRESHOLD) continue;
        if (coverage < VIEWPORT_COVERAGE_MIN && !isFullWidth) continue;
        continue;
      }

      // For any position with privacy signal: apply relaxed thresholds
      if (hasAnyPrivacySignal) {
        const effectiveCovMin = (privacyClass || privacyAttributes) ? VIEWPORT_COVERAGE_MIN_CLASSID : VIEWPORT_COVERAGE_MIN_PRIVACY;
        if (coverage < effectiveCovMin && !isFullWidth) continue;
      }

      // Filter out likely navigation bars (top bar, small height, no privacy text)
      if (rect.top < 10 && rect.height < NAV_HEIGHT_MAX && !privacyText) continue;

      if (seen.has(el)) continue;
      seen.add(el);

      candidates.push({
        element: el,
        zIndex,
        coverage,
        rect: { width: rect.width, height: rect.height, top: rect.top, left: rect.left },
        hasPrivacyText: privacyText,
      });
    }

    candidates.sort((a, b) => b.zIndex - a.zIndex || b.coverage - a.coverage);
    return candidates;
  }

  return { findOverlayCandidates, hasPrivacyText, hasStrongPrivacySignal, isLikelyConfirmationDialog };
})();
