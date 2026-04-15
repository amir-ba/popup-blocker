// Curated database of known cookie/privacy popup selectors
const CookiePopupHeuristics = (() => {
  const ID_SELECTORS = [
    '#onetrust-banner-sdk',
    '#onetrust-consent-sdk',
    '#CybotCookiebotDialog',
    '#CybotCookiebotDialogBodyUnderlay',
    '#cookie-law-info-bar',
    '#cookie-law-info-again',
    '#gdpr-consent-tool-wrapper',
    '#cookie-notice',
    '#cc-main',
    '#truste-consent-track',
    '#truste-consent-content',
    '#evidon-barrier-wrapper',
    '#evidon-banner',
    '#usercentrics-root',
    '#usercentrics-cmp-ui',
    '#cookiescript_injected',
    '#cookiescript_wrapper',
    '#hs-eu-cookie-confirmation',
    '#iubenda-cs-banner',
    '#didomi-host',
    '#didomi-popup',
    '#moove_gdpr_cookie_info_bar',
    '#catapult-cookie-bar',
    '#gdpr-cookie-notice',
    '#cookie-popup',
    '#cookie-consent',
    '#cookie-banner',
    '#cookieConsentContainer',
    '#js-cookie-banner',
    '#cnil-consent',
    '#cookie_notification',
    '#cookieModal',
    '#privacy-popup',
    '#consent-bump',
    '#klaro',
    '#tarteaucitronRoot',
    '#tarteaucitronAlertBig',
    '#cookieChoiceInfo',
    '#cmpbox',
    '#cmpbox2',
    '#consent_blackbar',
    '#cookie-disclaimer',
    '#eucookielaw',
    '#cookie-bar',
    '#cookiebanner',
    '#cookie-policy-panel',
    '#cookie-consent-banner',
    '#cookie-consent-dialog',
    '#notice',
    '#cookie-hint',
    '#consent-layer',
    '#privacy-layer',
    '#dsgvo-notice',
    '[id^="sp_message_container"]',
  ];

  const CLASS_SELECTORS = [
    '.cookie-banner',
    '.cookie-consent',
    '.cookie-notice',
    '.consent-banner',
    '.cc-window',
    '.cc-banner',
    '.cc-overlay',
    '.cmp-container',
    '.privacy-popup',
    '.gdpr-banner',
    '.gdpr-popup',
    '.qc-cmp2-container',
    '.qc-cmp-ui-container',
    '.js-cookie-consent',
    '.cookie-consent-banner',
    '.cookie-modal',
    '.cookie-overlay',
    '.cookie-wall',
    '.cookie-warning',
    '.cookiePopup',
    '.cookieBar',
    '.cookie-compliance',
    '.consent-modal',
    '.consent-overlay',
    '.consent-popup',
    '.consent-wall',
    '.privacy-banner',
    '.privacy-notice',
    '.cmp-banner',
    '.cookie-alert',
    '.snigel-cmp-framework',
    '.notice-cookie',
    '.dsgvo-banner',
    '.privacy-layer',
    '.consent-layer',
  ];

  const ATTRIBUTE_SELECTORS = [
    '[data-cookieconsent]',
    '[data-cookie-banner]',
    '[data-cookie-notice]',
    '[aria-label*="cookie" i]',
    '[aria-label*="consent" i]',
    '[aria-label*="privacy" i]',
    '[aria-label*="GDPR" i]',
    '[role="dialog"][class*="cookie" i]',
    '[role="dialog"][class*="consent" i]',
    '[role="dialog"][id*="cookie" i]',
    '[role="alertdialog"][class*="cookie" i]',
    '[data-testid*="cookie" i]',
    '[data-testid*="consent" i]',
    '[id^="sp_message_container"]',
    'iframe[id^="sp_message_iframe"]',
    '.sp_message_container',
  ];

  const ALL_SELECTORS = [...ID_SELECTORS, ...CLASS_SELECTORS, ...ATTRIBUTE_SELECTORS];

  function isVisible(el) {
    // offsetParent is null for position:fixed and hidden elements
    // So we need to check computed style directly for fixed elements
    if (el.offsetParent !== null) return true;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (style.position === 'fixed' || style.position === 'sticky') return true;
    return false;
  }

  function findByHeuristic() {
    const found = [];
    for (const selector of ALL_SELECTORS) {
      try {
        const elements = document.querySelectorAll(selector);
        elements.forEach(el => {
          if (!found.includes(el) && isVisible(el)) {
            found.push(el);
          }
        });
      } catch (e) {
        // Invalid selector, skip
      }
    }
    return found;
  }

  function getSelectorForElement(el) {
    if (el.id) {
      for (const sel of ID_SELECTORS) {
        if (sel === `#${el.id}`) return sel;
      }
    }
    for (const sel of CLASS_SELECTORS) {
      const className = sel.slice(1);
      if (el.classList.contains(className)) return sel;
    }
    for (const sel of ATTRIBUTE_SELECTORS) {
      try {
        if (el.matches(sel)) return sel;
      } catch (e) { /* skip */ }
    }
    if (el.id) return `#${el.id}`;
    if (el.className && typeof el.className === 'string') {
      return `.${el.className.trim().split(/\s+/).join('.')}`;
    }
    return el.tagName.toLowerCase();
  }

  return { findByHeuristic, getSelectorForElement, ALL_SELECTORS };
})();
