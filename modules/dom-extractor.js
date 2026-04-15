// Extracts lightweight DOM skeletons for LLM analysis
const DomExtractor = (() => {
  const MAX_TEXT_PREVIEW = 200;
  const MAX_CHILDREN_DEPTH = 2;
  const MAX_BUTTONS = 20;
  const CLICKABLE_SELECTOR = [
    'button',
    'a',
    '[role="button"]',
    'input[type="button"]',
    'input[type="submit"]',
    '[onclick]',
  ].join(', ');

  function getVisibleClickables(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(CLICKABLE_SELECTOR)).filter((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  }

  function getButtonText(el) {
    return ((el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ')).substring(0, 120);
  }

  function extractButtons(container) {
    const clickables = getVisibleClickables(container).slice(0, MAX_BUTTONS);
    return clickables.map((el, index) => ({
      index,
      tag: el.tagName.toLowerCase(),
      text: getButtonText(el),
      ariaLabel: (el.getAttribute('aria-label') || '').trim().substring(0, 120),
      title: (el.getAttribute('title') || '').trim().substring(0, 120),
      id: el.id || '',
      classes: Array.from(el.classList).slice(0, 8),
    }));
  }

  function extractSkeleton(element, depth = 0) {
    if (!element || depth > MAX_CHILDREN_DEPTH) return null;

    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();

    let textPreview = '';
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        textPreview += node.textContent.trim() + ' ';
      }
    }
    textPreview = textPreview.trim().substring(0, MAX_TEXT_PREVIEW);

    if (!textPreview && depth === 0) {
      textPreview = (element.textContent || '').trim().substring(0, MAX_TEXT_PREVIEW);
    }

    const skeleton = {
      tag: element.tagName.toLowerCase(),
      id: element.id || '',
      classes: Array.from(element.classList),
      textPreview,
      childCount: element.children.length,
      position: style.position,
      zIndex: parseInt(style.zIndex, 10) || 0,
      rect: {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        top: Math.round(rect.top),
        left: Math.round(rect.left),
      },
    };

    if (depth === 0) {
      skeleton.buttons = extractButtons(element);
    }

    if (depth < MAX_CHILDREN_DEPTH && element.children.length > 0) {
      skeleton.children = [];
      const maxChildren = depth === 0 ? 10 : 5;
      for (let i = 0; i < Math.min(element.children.length, maxChildren); i++) {
        const childSkeleton = extractSkeleton(element.children[i], depth + 1);
        if (childSkeleton) skeleton.children.push(childSkeleton);
      }
    }

    return skeleton;
  }

  function buildPromptPayload(candidates) {
    const skeletons = candidates.map((candidate, index) => ({
      index,
      ...extractSkeleton(candidate.element),
    }));

    let payload = JSON.stringify(skeletons);
    if (payload.length > 8000) {
      const simplified = skeletons.map(s => {
        const { children, ...rest } = s;
        return rest;
      });
      payload = JSON.stringify(simplified);
    }

    return payload;
  }

  return { extractSkeleton, buildPromptPayload, getVisibleClickables, extractButtons };
})();
