// Finds fixed/sticky overlay candidate elements for LLM analysis
const OverlayDetector = (() => {
  const Z_INDEX_THRESHOLD = 100;
  const VIEWPORT_COVERAGE_MIN = 0.1;
  const NAV_HEIGHT_MAX = 80;

  const PRIVACY_KEYWORDS = [
    'cookie', 'consent', 'privacy', 'gdpr', 'data protection',
    'we use', 'accept', 'agree', 'preferences', 'tracking',
    'personalize', 'personalise', 'third party', 'analytics',
    'advertising', 'legitimate interest', 'opt out', 'opt-out',
    'manage cookies', 'cookie policy', 'privacy policy',
    'necessary cookies', 'functional cookies', 'reject all',
    'accept all', 'cookie settings', 'cookie preferences',
  ];

  function hasPrivacyText(el) {
    const text = (el.textContent || '').toLowerCase().substring(0, 2000);
    return PRIVACY_KEYWORDS.some(keyword => text.includes(keyword));
  }

  function findOverlayCandidates() {
    const candidates = [];
    const skipTags = new Set(['script', 'style', 'link', 'meta', 'head', 'noscript', 'br', 'hr']);
    const allElements = document.querySelectorAll('*');

    for (const el of allElements) {
      if (el === document.body || el === document.documentElement) continue;
      if (skipTags.has(el.tagName.toLowerCase())) continue;

      const style = window.getComputedStyle(el);
      const position = style.position;
      if (position !== 'fixed' && position !== 'sticky') continue;

      const zIndex = parseInt(style.zIndex, 10) || 0;
      if (zIndex <= Z_INDEX_THRESHOLD) continue;

      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) continue;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      const viewportArea = window.innerWidth * window.innerHeight;
      const elementArea = rect.width * rect.height;
      const coverage = elementArea / viewportArea;
      const isFullWidth = rect.width >= window.innerWidth * 0.9;

      if (coverage < VIEWPORT_COVERAGE_MIN && !isFullWidth) continue;

      // Filter out likely navigation bars (top bar, small height, no privacy text)
      if (rect.top < 10 && rect.height < NAV_HEIGHT_MAX && !hasPrivacyText(el)) continue;

      candidates.push({
        element: el,
        zIndex,
        coverage,
        rect: { width: rect.width, height: rect.height, top: rect.top, left: rect.left },
        hasPrivacyText: hasPrivacyText(el),
      });
    }

    candidates.sort((a, b) => b.zIndex - a.zIndex || b.coverage - a.coverage);
    return candidates;
  }

  return { findOverlayCandidates, hasPrivacyText };
})();
