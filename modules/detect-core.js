/**
 * Scrappey Bot Detector - matching core
 * Pure functions: no chrome.* and no DOM, so the tests run them in Node.
 */
(function (root) {
  'use strict';

  const CATEGORY_LABELS = { antibot: 'Anti-Bot', captcha: 'CAPTCHA', fingerprint: 'Fingerprint' };
  const REPORT_THRESHOLD = 50;
  const regexCache = new Map();

  function toRegex(rule) {
    const flags = rule.caseSensitive ? '' : 'i';
    const key = flags + '/' + rule.match;
    if (!regexCache.has(key)) regexCache.set(key, new RegExp(rule.match, flags));
    return regexCache.get(key);
  }

  function includes(rule, text) {
    if (!text) return false;
    if (rule.regex) return toRegex(rule).test(text);
    return rule.caseSensitive
      ? text.includes(rule.match)
      : text.toLowerCase().includes(rule.match.toLowerCase());
  }

  /** Names (cookies, headers) must match in full unless the rule says prefix or regex. */
  function nameMatches(rule, name) {
    if (rule.regex) return toRegex(rule).test(name);
    const a = name.toLowerCase();
    const b = rule.match.toLowerCase();
    return rule.prefix ? a.startsWith(b) : a === b;
  }

  function hostMatches(rule, hostname) {
    const host = rule.match.toLowerCase();
    return hostname === host || hostname.endsWith('.' + host);
  }

  function evidence(detector, type, rule, label) {
    return {
      id: detector.id,
      type,
      // A regular expression says little to a reader, so its note is shown instead.
      rule: label || (rule.regex ? rule.note : rule.match || rule.target),
      confidence: rule.score,
      description: rule.note || ''
    };
  }

  function normalizeDetector(raw) {
    if (!raw || !raw.detector || raw.detector.active === false) return null;
    return {
      id: raw.detector.id,
      name: raw.detector.label,
      type: raw.detector.type,
      category: CATEGORY_LABELS[raw.detector.type],
      icon: (raw.meta && raw.meta.icon) || 'vendor-default.png',
      website: (raw.meta && raw.meta.vendorUrl) || '',
      description: raw.info || '',
      minMatches: raw.detector.minMatches || 1,
      patterns: raw.patterns || {}
    };
  }

  /** Match one network request. The query string only counts for rules with "query": true. */
  function matchRequest(detectors, url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return [];
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return [];
    const bare = parsed.origin + parsed.pathname;
    const found = [];
    for (const d of detectors) {
      for (const rule of d.patterns.hosts || []) {
        if (hostMatches(rule, parsed.hostname)) found.push(evidence(d, 'url', rule));
      }
      for (const rule of d.patterns.urls || []) {
        if (includes(rule, rule.query ? parsed.href : bare)) found.push(evidence(d, 'url', rule));
      }
    }
    return found;
  }

  /** headers: [{ name, value }] */
  function matchHeaders(detectors, headers) {
    const found = [];
    for (const d of detectors) {
      for (const rule of d.patterns.headers || []) {
        const hit = (headers || []).some(h =>
          nameMatches(rule, h.name) &&
          (!rule.value || (h.value || '').toLowerCase().includes(rule.value.toLowerCase())));
        if (hit) found.push(evidence(d, 'header', rule, rule.value ? `${rule.match}: ${rule.value}` : ''));
      }
    }
    return found;
  }

  function matchCookies(detectors, names) {
    const found = [];
    for (const d of detectors) {
      for (const rule of d.patterns.cookies || []) {
        if (names.some(name => nameMatches(rule, name))) found.push(evidence(d, 'cookie', rule));
      }
    }
    return found;
  }

  /**
   * page: { selectors, globals, inline, text, hooks, blocked }
   * "content" rules read inline script code. Rules with "blockPage": true read the visible
   * text, and only on pages that look like a block or challenge page, so an article that
   * mentions a vendor is not reported.
   */
  function matchPage(detectors, page) {
    const found = [];
    const selectors = new Set(page.selectors || []);
    const globals = new Set(page.globals || []);
    const hooks = page.hooks || {};
    for (const d of detectors) {
      const p = d.patterns;
      for (const rule of p.dom || []) {
        if (selectors.has(rule.match)) found.push(evidence(d, 'dom', rule));
      }
      for (const rule of p.globals || []) {
        if (globals.has(rule.match)) found.push(evidence(d, 'window', rule));
      }
      for (const rule of p.content || []) {
        const text = rule.blockPage ? (page.blocked ? page.text : '') : page.inline;
        if (includes(rule, text)) found.push(evidence(d, 'content', rule));
      }
      const hookHits = (p.jsHooks || []).filter(rule => (hooks[rule.target] || 0) >= (rule.min || 1));
      if (hookHits.length >= d.minMatches) {
        for (const rule of hookHits) found.push(evidence(d, 'js_hook', rule));
      }
    }
    return found;
  }

  /** The page itself was refused or replaced by a challenge. */
  function looksBlocked(status, text) {
    if (status === 401 || status === 403 || status === 405 || status === 429 || status === 503) return true;
    return (text || '').trim().length < 1500;
  }

  /** Best single piece of evidence, plus 3 points for every further distinct one. */
  function score(matches) {
    const best = Math.max(...matches.map(m => m.confidence));
    return Math.min(100, best + (matches.length - 1) * 3);
  }

  function dedupe(matches) {
    const seen = new Map();
    for (const m of matches) seen.set(`${m.id}|${m.type}|${m.rule}`, m);
    return [...seen.values()];
  }

  function buildDetections(detectors, matches, { fingerprinting = true } = {}) {
    const all = dedupe(matches);
    const order = { antibot: 0, captcha: 1, fingerprint: 2 };
    const results = [];
    for (const d of detectors) {
      if (d.type === 'fingerprint' && !fingerprinting) continue;
      const own = all.filter(m => m.id === d.id);
      if (!own.length) continue;
      const confidence = score(own);
      if (confidence < REPORT_THRESHOLD) continue;
      results.push({
        id: d.id,
        name: d.name,
        type: d.type,
        category: d.category,
        confidence,
        icon: d.icon,
        website: d.website,
        description: d.description,
        matches: own.map(({ id, ...m }) => m).sort((a, b) => b.confidence - a.confidence)
      });
    }
    return results.sort((a, b) => order[a.type] - order[b.type] || b.confidence - a.confidence);
  }

  /** What the page collector has to look for. */
  function pageProbes(detectors) {
    const pick = key => [...new Set(detectors.flatMap(d => (d.patterns[key] || []).map(r => r.match)))];
    return { selectors: pick('dom'), globals: pick('globals') };
  }

  const api = {
    normalizeDetector, matchRequest, matchHeaders, matchCookies, matchPage,
    looksBlocked, dedupe, buildDetections, pageProbes, REPORT_THRESHOLD
  };
  root.DetectCore = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
