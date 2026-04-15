// Finds overlay candidate elements for LLM analysis
const OverlayDetector = (() => {
  const Z_INDEX_THRESHOLD = 100;
  const Z_INDEX_THRESHOLD_PRIVACY = 1; // Lower bar when privacy text is present
  const VIEWPORT_COVERAGE_MIN = 0.1;
  const VIEWPORT_COVERAGE_MIN_PRIVACY = 0.02; // Smaller popups count if privacy text
  const VIEWPORT_COVERAGE_MIN_CLASSID = 0.01; // Tiny bar still counts if class/id matches
  const NAV_HEIGHT_MAX = 80;

  const PRIVACY_KEYWORDS = [
    'cookie', 'consent', 'privacy', 'gdpr', 'data protection',
    'we use', 'accept', 'agree', 'preferences', 'tracking',
    'personalize', 'personalise', 'third party', 'analytics',
    'advertising', 'legitimate interest', 'opt out', 'opt-out',
    'manage cookies', 'cookie policy', 'privacy policy',
    'necessary cookies', 'functional cookies', 'reject all',
    'accept all', 'cookie settings', 'cookie preferences',
    'datenschutz', 'einwilligung', 'einverstanden', // German
    'tout refuser', 'tout accepter', // French
    'rechazar todo', 'aceptar todo', // Spanish
  ];

  const PRIVACY_SELECTORS = [
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[aria-modal="true"]',
  ];

  const PRIVACY_CLASS_ID_PATTERNS = [
    /cookie/i, /consent/i, /gdpr/i, /privacy/i, /cmp/i,
    /banner/i, /notice/i, /popup/i, /modal/i, /overlay/i,
    /datenschutz/i, /cc[-_]?banner/i, /cc[-_]?window/i,
  ];

  function hasPrivacyText(el) {
    const text = (el.textContent || '').toLowerCase().substring(0, 2000);
    return PRIVACY_KEYWORDS.some(keyword => text.includes(keyword));
  }

  function matchesPrivacySelector(el) {
    return PRIVACY_SELECTORS.some(sel => {
      try { return el.matches(sel); } catch (e) { return false; }
    });
  }

  function hasPrivacyClassOrId(el) {
    const classStr = typeof el.className === 'string' ? el.className : '';
    const idStr = el.id || '';
    const combined = classStr + ' ' + idStr;
    return PRIVACY_CLASS_ID_PATTERNS.some(p => p.test(combined));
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
      const privacyClass = hasPrivacyClassOrId(el);
      // An iframe-only container with dialog role is a strong CMP signal
      const hasIframeCMP = privacyRole && el.querySelector('iframe') && el.children.length <= 2;
      const hasAnyPrivacySignal = privacyText || privacyRole || privacyClass || hasIframeCMP;

      // For relative/static elements: tiered privacy signal requirement
      if (isOther) {
        // Tier 1: dialog role (with or without class/id) — likely a real modal
        // Tier 2: class/id match + privacy text — strong cookie banner signal
        // Tier 3: class/id match alone — weaker, needs larger size
        const tier1 = privacyRole;
        const tier2 = privacyClass && privacyText;
        const tier3 = privacyClass;
        if (!tier1 && !tier2 && !tier3) continue;
        const minCov = (tier1 || tier2) ? VIEWPORT_COVERAGE_MIN_CLASSID : VIEWPORT_COVERAGE_MIN_PRIVACY;
        if (coverage < minCov && !isFullWidth) continue;
      }

      // For absolute-positioned elements: require at least one privacy signal
      if (isAbsolute && !hasAnyPrivacySignal) continue;

      // For fixed/sticky without privacy: apply strict thresholds
      if (isOverlay && !hasAnyPrivacySignal) {
        if (zIndex <= Z_INDEX_THRESHOLD) continue;
        if (coverage < VIEWPORT_COVERAGE_MIN && !isFullWidth) continue;
      }

      // For any position with privacy signal: apply relaxed thresholds
      if (hasAnyPrivacySignal) {
        const effectiveCovMin = privacyClass ? VIEWPORT_COVERAGE_MIN_CLASSID : VIEWPORT_COVERAGE_MIN_PRIVACY;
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

  return { findOverlayCandidates, hasPrivacyText };
})();
