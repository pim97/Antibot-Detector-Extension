/**
 * Scrappey Bot Detector - page collector
 * collectPage is injected into the page's own world with chrome.scripting.executeScript,
 * so it has to be self-contained.
 */
function collectPage(selectors, globals) {
  const MAX_INLINE = 1000000;
  const out = { selectors: [], globals: [], inline: '', text: '', urls: [], hooks: {} };

  for (const selector of selectors) {
    try {
      if (document.querySelector(selector)) out.selectors.push(selector);
    } catch { /* invalid selector */ }
  }

  for (const path of globals) {
    try {
      let value = window;
      for (const part of path.split('.')) value = value == null ? undefined : value[part];
      // <div id="turnstile"> also creates window.turnstile: elements are not evidence.
      const isElement = value instanceof Element || value instanceof HTMLCollection || value instanceof Window;
      if (value !== undefined && value !== null && !isElement) out.globals.push(path);
    } catch { /* getter threw */ }
  }

  for (const script of document.scripts) {
    if (script.src) out.urls.push(script.src);
    else if (out.inline.length < MAX_INLINE && !/json/i.test(script.type)) out.inline += '\n' + script.textContent;
  }
  out.inline = out.inline.slice(0, MAX_INLINE);
  for (const frame of document.querySelectorAll('iframe[src]')) out.urls.push(frame.src);
  out.text = ((document.title || '') + '\n' + (document.body ? document.body.innerText : '')).slice(0, 5000);

  const detail = {};
  document.dispatchEvent(new CustomEvent('scrappey-detector-read', { detail }));
  out.hooks = detail.hooks || {};
  return out;
}

if (typeof module !== 'undefined') module.exports = { collectPage };
