/**
 * Scrappey Bot Detector - background service worker
 * Collects evidence per tab (requests, headers, cookies, page) and turns it into detections.
 * Only matched rules are kept, never full request URLs, cookie values or page content.
 */
importScripts('modules/detect-core.js', 'modules/page-collector.js');

const HOOK_SCRIPT_ID = 'scrappey-page-hooks';
const RESCAN_DELAY = 3000;
const DEFAULTS = {
  scrappey_enabled: true,
  scrappey_show_fingerprinting: true,
  scrappey_auto_scan: true
};

let detectors = [];
let settings = { ...DEFAULTS };
const tabs = new Map();

const ready = initialize();

async function initialize() {
  const [loaded, stored, session] = await Promise.all([
    loadDetectors(),
    chrome.storage.local.get(DEFAULTS),
    chrome.storage.session.get(null)
  ]);
  detectors = loaded;
  settings = stored;
  for (const [key, value] of Object.entries(session)) {
    if (key.startsWith('tab_')) tabs.set(Number(key.slice(4)), value);
  }
  await syncHooks();
}

async function loadDetectors() {
  const getJson = async path => (await fetch(chrome.runtime.getURL(path))).json();
  const index = await getJson('detectors/index.json');
  const files = Object.entries(index.categories)
    .flatMap(([category, { detectors: names }]) => names.map(name => `detectors/${category}/detect-${name}.json`));
  const raw = await Promise.all(files.map(file => getJson(file).catch(error => {
    console.error(`[Scrappey] Could not load ${file}`, error);
    return null;
  })));
  return raw.map(DetectCore.normalizeDetector).filter(Boolean);
}

/** The hooks touch the page, so they are only registered while they are wanted. */
let hookSync = Promise.resolve();
function syncHooks() {
  hookSync = hookSync.then(async () => {
    const wanted = settings.scrappey_enabled && settings.scrappey_show_fingerprinting;
    const [current] = await chrome.scripting.getRegisteredContentScripts({ ids: [HOOK_SCRIPT_ID] });
    if (wanted && !current) {
      await chrome.scripting.registerContentScripts([{
        id: HOOK_SCRIPT_ID,
        matches: ['http://*/*', 'https://*/*'],
        js: ['modules/page-hooks.js'],
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: false
      }]);
    } else if (!wanted && current) {
      await chrome.scripting.unregisterContentScripts({ ids: [HOOK_SCRIPT_ID] });
    }
  }).catch(error => console.error('[Scrappey] Could not update the page hooks', error));
  return hookSync;
}

const isWebUrl = url => /^https?:\/\//.test(url || '');
const hostOf = url => { try { return new URL(url).hostname; } catch { return ''; } };
/** Good enough to tell the site's own hosts from third parties. */
const siteOf = host => host.split('.').slice(-2).join('.');

function newTabState(url, requestId = '') {
  return { url, host: hostOf(url), requestId, status: 0, network: [], cookies: [], page: [], scannedAt: 0 };
}

async function saveTab(tabId) {
  const state = tabs.get(tabId);
  if (state) await chrome.storage.session.set({ [`tab_${tabId}`]: state });
}

function dropTab(tabId) {
  tabs.delete(tabId);
  return chrome.storage.session.remove(`tab_${tabId}`);
}

function detectionsFor(tabId) {
  const state = tabs.get(tabId);
  if (!state) return [];
  return DetectCore.buildDetections(
    detectors,
    [...state.network, ...state.cookies, ...state.page],
    { fingerprinting: settings.scrappey_show_fingerprinting }
  );
}

/** Add evidence, and publish it only when it is new. */
async function addNetworkEvidence(tabId, matches) {
  const state = tabs.get(tabId);
  if (!state || !matches.length) return;
  const merged = DetectCore.dedupe([...state.network, ...matches]);
  if (merged.length === state.network.length) return;
  state.network = merged;
  await saveTab(tabId);
  if (state.scannedAt) await publish(tabId);
}

async function publish(tabId) {
  await updateBadge(tabId);
  chrome.runtime.sendMessage({ type: 'DETECTION_UPDATE', tabId }).catch(() => { /* popup closed */ });
}

async function updateBadge(tabId) {
  const state = tabs.get(tabId);
  const count = settings.scrappey_enabled && state && state.scannedAt
    ? detectionsFor(tabId).filter(d => d.type !== 'fingerprint').length
    : 0;
  try {
    await chrome.action.setBadgeText({ tabId, text: count ? String(count) : '' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: count > 2 ? '#FF4444' : '#FFA500' });
  } catch { /* tab closed */ }
}

// ---- Network evidence ----

/** Requests of the page itself and of its direct frames; not those made inside ad frames. */
function isPageRequest(details) {
  return details.frameId === 0 || (details.type === 'sub_frame' && details.parentFrameId === 0);
}

const REQUEST_FILTER = { urls: ['http://*/*', 'https://*/*'] };

chrome.webRequest.onBeforeRequest.addListener(details => {
  if (details.tabId < 0 || details.type === 'main_frame' || !isPageRequest(details)) return;
  ready.then(() => {
    const state = tabs.get(details.tabId);
    if (!settings.scrappey_enabled || !state) return;
    // A late beacon of the previous page must not count for the new one.
    if (details.frameId === 0 && isWebUrl(details.initiator) && hostOf(details.initiator) !== state.host) return;
    return addNetworkEvidence(details.tabId, DetectCore.matchRequest(detectors, details.url));
  });
}, REQUEST_FILTER);

chrome.webRequest.onHeadersReceived.addListener(details => {
  if (details.tabId < 0 || !isPageRequest(details)) return;
  if (details.documentLifecycle === 'prerender') return;
  ready.then(async () => {
    if (!settings.scrappey_enabled) return;
    const { tabId, type, url, requestId, statusCode, responseHeaders = [] } = details;

    if (type === 'main_frame') {
      const isDownload = responseHeaders.some(h =>
        h.name.toLowerCase() === 'content-disposition' && /^\s*attachment/i.test(h.value || ''));
      if (isDownload || statusCode === 204) return;
      const previous = tabs.get(tabId);
      const sameChain = previous && previous.requestId === requestId && previous.host === hostOf(url);
      const state = sameChain ? { ...previous, url } : newTabState(url, requestId);
      state.status = statusCode;
      tabs.set(tabId, state);
      await saveTab(tabId);
      // A protection can live on the page's own address, such as a queue or a challenge host.
      await addNetworkEvidence(tabId, DetectCore.matchRequest(detectors, url));
    }

    const state = tabs.get(tabId);
    if (state && siteOf(hostOf(url)) === siteOf(state.host)) {
      await addNetworkEvidence(tabId, DetectCore.matchHeaders(detectors, responseHeaders));
    }
  });
}, REQUEST_FILTER, ['responseHeaders']);

// ---- Page scan ----

async function scanTab(tabId) {
  await ready;
  if (!settings.scrappey_enabled) return;
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return;
  }
  if (!isWebUrl(tab.url)) return;

  // No request was seen for this page (service worker, prerender, installed just now).
  if (!tabs.has(tabId) || tabs.get(tabId).host !== hostOf(tab.url)) tabs.set(tabId, newTabState(tab.url));
  const state = tabs.get(tabId);
  state.url = tab.url;

  const cookies = await chrome.cookies.getAll({ url: tab.url }).catch(() => []);
  state.cookies = DetectCore.matchCookies(detectors, cookies.map(c => c.name));

  try {
    const { selectors, globals } = DetectCore.pageProbes(detectors);
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: collectPage,
      args: [selectors, globals]
    });
    const page = injection && injection.result;
    if (page) {
      page.blocked = DetectCore.looksBlocked(state.status, page.text);
      state.page = DetectCore.matchPage(detectors, page);
      state.network = DetectCore.dedupe([
        ...state.network,
        ...page.urls.flatMap(url => DetectCore.matchRequest(detectors, url))
      ]);
    }
  } catch { /* error page, or a page extensions may not read */ }

  // The tab moved on while it was being scanned.
  if (tabs.get(tabId) !== state) return;
  state.scannedAt = Date.now();
  await saveTab(tabId);
  await publish(tabId);
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;
  ready.then(async () => {
    if (!settings.scrappey_enabled || !settings.scrappey_auto_scan) return;
    await scanTab(tabId);
    // Many protections start after the load event.
    const state = tabs.get(tabId);
    setTimeout(() => { if (state && tabs.get(tabId) === state) scanTab(tabId); }, RESCAN_DELAY);
  });
});

chrome.tabs.onRemoved.addListener(tabId => { ready.then(() => dropTab(tabId)); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  ready.then(async () => {
    let changed = false;
    for (const key of Object.keys(DEFAULTS)) {
      if (!changes[key]) continue;
      settings[key] = changes[key].newValue ?? DEFAULTS[key];
      changed = true;
    }
    if (!changed) return;
    if (!settings.scrappey_enabled) {
      const ids = [...tabs.keys()];
      await Promise.all(ids.map(dropTab));
      await Promise.all(ids.map(updateBadge));
    } else {
      await Promise.all([...tabs.keys()].map(updateBadge));
    }
    await syncHooks();
  });
});

chrome.runtime.onInstalled.addListener(() => { ready.then(syncHooks); });

// ---- Popup ----

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (message.type !== 'GET_DETECTIONS' && message.type !== 'RUN_DETECTION') return false;
  (async () => {
    await ready;
    const known = tabs.get(message.tabId);
    // Tabs that were open before the extension started have no scan yet.
    if (message.type === 'RUN_DETECTION' || (settings.scrappey_auto_scan && !(known && known.scannedAt))) {
      await scanTab(message.tabId);
    }
    const state = tabs.get(message.tabId);
    return {
      enabled: settings.scrappey_enabled,
      scanned: Boolean(state && state.scannedAt),
      status: state ? state.status : 0,
      detections: detectionsFor(message.tabId)
    };
  })().then(sendResponse);
  return true;
});
