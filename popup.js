/**
 * Scrappey Bot Detector - Popup Script
 * The protections of the current page, caught in Tealy's web.
 */

// Global state
let currentDetections = [];
let currentTabId = null;
let currentTabUrl = '';
let selectedId = null;
let showList = false;
/** scanning | paused | unreadable | failed | waiting | done */
let view = 'scanning';
let httpStatus = 0;
let autoScanOn = true;

// Scrappey API Configuration
const SCRAPPEY_API_BASE = 'https://publisher.scrappey.com/api/v1';

const ALL_SITES = { origins: ['http://*/*', 'https://*/*'] };

const $ = id => document.getElementById(id);

/**
 * Initialize the popup
 */
document.addEventListener('DOMContentLoaded', async () => {
  drawWeb();
  initializeEventListeners();
  $('version').textContent = `v${chrome.runtime.getManifest().version}`;

  await loadSettings();
  await loadCurrentTab();

  // Check Scrappey API status if key is configured
  await checkScrappeyBalance();
});

/**
 * Initialize all event listeners
 */
function initializeEventListeners() {
  $('enableToggle').addEventListener('change', handleToggleChange);

  $('settingsBtn').addEventListener('click', openSettings);
  $('closeSettings').addEventListener('click', closeSettings);

  $('viewBtn').addEventListener('click', () => setListView(!showList));
  $('copyBtn').addEventListener('click', copyReport);
  $('screenshotBtn').addEventListener('click', takeScreenshot);
  $('rescanBtn').addEventListener('click', scan);
  $('scanMoreBtn').addEventListener('click', () => $('autoScan').click());

  $('showFingerprinting').addEventListener('change', saveSettings);
  $('autoScan').addEventListener('change', handleAutoScanChange);

  $('saveApiKey').addEventListener('click', saveApiKey);
  $('checkBalance').addEventListener('click', checkScrappeyBalance);
}

/** Chrome keeps extensions out of its own pages and out of its store. */
function isReadable(url) {
  return /^https?:\/\//.test(url || '') &&
    !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)(\/|$)/.test(url);
}

/**
 * Load current tab information and detections
 */
async function loadCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      view = 'failed';
      render();
      return;
    }
    currentTabId = tab.id;
    currentTabUrl = tab.url || '';
    $('siteUrl').textContent = describeUrl(currentTabUrl);
    $('siteUrl').title = currentTabUrl;
    await scan();
  } catch (error) {
    console.error('[Scrappey] Error loading tab:', error);
    view = 'failed';
    render();
  }
}

function describeUrl(address) {
  try {
    const url = new URL(address);
    if (!/^https?:$/.test(url.protocol)) return address;
    return url.hostname + (url.pathname !== '/' ? url.pathname : '');
  } catch {
    return address;
  }
}

/**
 * Scan the current page and show what was found
 */
async function scan() {
  if ($('enableToggle').checked && isReadable(currentTabUrl)) {
    view = 'scanning';
    render();
  }
  await loadDetections('RUN_DETECTION');
}

/**
 * Show the detections of the current tab
 */
async function loadDetections(type = 'GET_DETECTIONS') {
  if (!isReadable(currentTabUrl)) {
    currentDetections = [];
    view = $('enableToggle').checked ? 'unreadable' : 'paused';
    render();
    return;
  }

  let response;
  try {
    response = await chrome.runtime.sendMessage({ type, tabId: currentTabId });
  } catch (error) {
    console.error('[Scrappey] Error loading detections:', error);
  }

  currentDetections = response?.detections || [];
  httpStatus = response?.status || 0;
  autoScanOn = response ? response.autoScan : true;
  if (!response) view = 'failed';
  else if (!response.enabled) view = 'paused';
  else if (!response.scanned) view = 'waiting';
  else view = 'done';
  render();
}

// ---- The web ----

const WEB_CENTER = { x: 210, y: 186 };
/** More catches than this no longer fit around Tealy; the list shows them all. */
const MAX_NODES = 8;

const TYPE_NAMES = { antibot: 'Anti-bot', captcha: 'CAPTCHA', fingerprint: 'Fingerprint' };

const TYPE_ICONS = {
  antibot: '<path d="M12 21s7-3.5 7-9.5V5.5L12 3 5 5.5v6c0 6 7 9.5 7 9.5z"></path>',
  captcha: '<rect x="4" y="4" width="16" height="16" rx="3"></rect><path d="m8 12 3 3 5-6"></path>',
  fingerprint: '<path d="M6 17c1-2 1-4 1-6a5 5 0 0 1 10 0c0 3 0 5-1 8M12 11c0 4-.5 7-2 10M4 12c0-5 3-9 8-9"></path>'
};

const EVIDENCE_NAMES = {
  cookie: 'Cookie',
  url: 'Request',
  content: 'Page code',
  dom: 'Element',
  window: 'Variable',
  js_hook: 'API call',
  header: 'Header'
};

/** What a detection means for the visitor. The rule file describes the product. */
const TYPE_IMPACT = {
  antibot: 'Automated visits may be challenged, slowed down or refused.',
  captcha: 'Visitors may have to complete a challenge before they can continue.',
  fingerprint: 'These details can help recognise a device, even without cookies.'
};

const sureness = confidence => (confidence >= 90 ? 'Certain' : confidence >= 65 ? 'Likely' : 'Possible');

/** Statuses that sites use to turn a visitor away; a 404 or 500 is no refusal. */
const isRefusal = status => [401, 403, 405, 429, 503].includes(status);

function drawWeb() {
  const point = (degrees, radius) => {
    const angle = degrees * Math.PI / 180;
    return `${(WEB_CENTER.x + radius * Math.cos(angle)).toFixed(1)} ${(WEB_CENTER.y + radius * Math.sin(angle)).toFixed(1)}`;
  };
  let path = '';
  for (let angle = 10; angle < 370; angle += 30) {
    path += `M${point(angle, 0)}L${point(angle, 330)}`;
    for (const radius of [48, 78, 110, 144, 180, 220, 264]) {
      path += `M${point(angle, radius)}Q${point(angle + 15, radius * 0.84)} ${point(angle + 30, radius)}`;
    }
  }
  $('webSilk').setAttribute('d', path);
}

/** Spread the catches evenly around Tealy, the surest ones closest. */
function placeNode(index, count, confidence) {
  const degrees = count === 1 ? -40 : -90 + 180 / count + index * 360 / count;
  const angle = degrees * Math.PI / 180;
  const distance = 0.92 + (100 - confidence) / 50 * 0.12;
  return {
    x: WEB_CENTER.x + 150 * distance * Math.cos(angle),
    y: WEB_CENTER.y + 110 * distance * Math.sin(angle)
  };
}

/** A name that fits under a circle. The sheet shows it in full. Cut here, as the saved image knows no CSS ellipsis. */
function shortName(name) {
  const short = name.replace(/^\w+ (?=reCAPTCHA|Turnstile)/, '').replace(/\s*\(.*\)$/, '').replace(/ (Bot Manage(ment|r)|Fingerprint(ing)?)$/, '');
  return short.length > 15 ? `${short.slice(0, 14).trim()}…` : short;
}

function iconHtml(detection) {
  if (detection.icon && detection.icon !== 'vendor-default.png') {
    return `<img src="detectors/icons/${escapeHtml(detection.icon)}" alt="">`;
  }
  return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0B4A43" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TYPE_ICONS[detection.type]}</svg>`;
}

function render() {
  const found = view === 'done' || view === 'scanning' ? currentDetections : [];
  if (!found.some(d => d.id === selectedId)) selectedId = found[0]?.id ?? null;
  if (!found.length) showList = false;

  const web = $('web');
  web.classList.toggle('shaking', view === 'scanning');
  web.classList.toggle('asleep', view === 'paused' || view === 'unreadable');
  web.classList.toggle('listing', showList);
  $('tealy').src = `assets/tealy-${view === 'scanning' ? 'scanning' : 'idle'}.svg`;

  renderHeader(found);
  renderNodes(found);
  renderList(found);
  renderSheet(found);
  $('scanNote').hidden = view !== 'done' || autoScanOn;

  const busy = view === 'scanning';
  $('rescanBtn').disabled = busy || view === 'paused' || view === 'unreadable';
  $('rescanBtn').textContent = busy ? 'Shaking the web' : 'Shake the web again';
  $('copyBtn').disabled = $('screenshotBtn').disabled = view !== 'done';
}

function renderHeader(found) {
  $('headline').textContent = {
    scanning: 'Looking around',
    paused: 'Paused',
    unreadable: 'Out of reach',
    failed: 'Scan failed',
    waiting: 'Not scanned yet',
    done: found.length ? `${found.length} caught` : 'Nothing caught'
  }[view];

  const badge = $('httpBadge');
  badge.hidden = view !== 'done' || httpStatus < 400;
  badge.textContent = isRefusal(httpStatus) ? `Refused, ${httpStatus}` : `HTTP ${httpStatus}`;

  const viewBtn = $('viewBtn');
  viewBtn.hidden = !found.length;
  viewBtn.setAttribute('aria-pressed', String(showList));
}

/** Rebuild a group of buttons without losing the keyboard's place in it. */
function replaceButtons(container, buttons) {
  const focused = container.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  container.replaceChildren(...buttons);
  if (focused) buttons.find(b => b.dataset.id === focused)?.focus({ preventScroll: true });
}

function catchButton(detection, className, html) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.id = detection.id;
  button.title = detection.name;
  button.setAttribute('aria-pressed', String(detection.id === selectedId));
  button.innerHTML = html;
  button.addEventListener('click', () => {
    selectedId = detection.id;
    render();
    $('sheetBody').scrollTop = 0;
  });
  return button;
}

function renderNodes(found) {
  const fits = found.length <= MAX_NODES;
  const shown = fits ? found : found.slice(0, MAX_NODES - 1);
  const count = fits ? found.length : MAX_NODES;
  let target = null;

  const nodes = shown.map((detection, index) => {
    const spot = placeNode(index, count, detection.confidence);
    if (detection.id === selectedId) target = spot;
    const node = catchButton(detection, 'node', `
      <span class="node-icon">${iconHtml(detection)}</span>
      <span class="node-label">${escapeHtml(shortName(detection.name))}</span>`);
    node.style.left = `${spot.x}px`;
    node.style.top = `${spot.y}px`;
    return node;
  });

  if (!fits) {
    const spot = placeNode(MAX_NODES - 1, count, 75);
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'node';
    more.dataset.id = 'more';
    more.setAttribute('aria-label', `Show all ${found.length} in a list`);
    more.innerHTML = `<span class="node-icon">+${found.length - shown.length}</span><span class="node-label">more</span>`;
    more.style.left = `${spot.x}px`;
    more.style.top = `${spot.y}px`;
    more.addEventListener('click', () => setListView(true));
    nodes.push(more);
    // The selected catch is one of those behind this node.
    if (!target && selectedId) target = spot;
  }
  replaceButtons($('webNodes'), nodes);

  // Tealy looks along the thread at the selected catch.
  const { x, y } = WEB_CENTER;
  $('webThread').setAttribute('d', target ? `M${x} ${y}L${target.x.toFixed(1)} ${target.y.toFixed(1)}` : '');
  const turn = target ? Math.atan2(target.y - y, target.x - x) * 180 / Math.PI + 90 : 0;
  $('tealy').style.transform = `rotate(${(turn > 180 ? turn - 360 : turn).toFixed(1)}deg)`;
}

function renderList(found) {
  const list = $('webList');
  list.hidden = !showList;
  replaceButtons(list, showList ? found.map(detection => catchButton(detection, 'row', `
    <span class="row-icon">${iconHtml(detection)}</span>
    <span class="row-name">${escapeHtml(detection.name)}</span>
    <span class="row-sure">${sureness(detection.confidence)}</span>`)) : []);
}

function setListView(on) {
  showList = on;
  render();
  const id = CSS.escape(selectedId || '');
  $('webList').querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  if (on) $('viewBtn').focus({ preventScroll: true });
}

// ---- The sheet ----

const MESSAGES = {
  scanning: ['Tealy is shaking the web', 'Checking cookies, scripts and page elements.'],
  paused: ['Tealy is asleep', 'No page is scanned until you turn scanning back on.'],
  unreadable: ['Tealy cannot go here', 'Chrome does not let extensions read this page. Open a website and try again.'],
  failed: ['The scan did not finish', 'Reload the page and shake the web again.'],
  waiting: ['This page is not scanned yet', 'Shake the web to scan it.'],
  done: ['The web is empty', 'No anti-bot system, CAPTCHA or fingerprinting was found on this page.']
};

function catchHtml(detection) {
  const evidence = detection.matches.map(match => `
    <dt>${escapeHtml(EVIDENCE_NAMES[match.type] || match.type)}</dt>
    <dd>${escapeHtml(match.rule)}</dd>`).join('');
  return `
    <div class="catch">
      <div class="catch-head">
        <h2>${escapeHtml(detection.name)}</h2>
        <span class="catch-category">${TYPE_NAMES[detection.type]}</span>
        <span class="catch-sure">${sureness(detection.confidence)}, ${detection.confidence}%</span>
      </div>
      <p class="catch-text">${TYPE_IMPACT[detection.type]}</p>
      <dl class="evidence">${evidence}</dl>
      <p class="catch-text">${escapeHtml(detection.description || '')}
        ${detection.website ? `<a href="${escapeHtml(detection.website)}" target="_blank" rel="noopener">Vendor site</a>` : ''}</p>
    </div>`;
}

function renderSheet(found) {
  const body = $('sheetBody');
  const selected = found.find(d => d.id === selectedId);
  let html;
  if (selected) {
    html = catchHtml(selected);
  } else {
    const refused = view === 'done' && isRefusal(httpStatus);
    const [title, text] = refused
      ? ['Refused, but by whom?', `The site answered ${httpStatus}, and nothing on the page shows which protection did it.`]
      : MESSAGES[view];
    html = `<div class="message"><h2>${title}</h2><p class="catch-text">${text}</p>
      ${view === 'paused' ? '<button class="btn primary" id="wakeBtn" type="button">Turn on</button>' : ''}</div>`;
  }
  // The live region should only speak up when something changed.
  if (body.dataset.html === html) return;
  body.dataset.html = html;
  body.innerHTML = html;
  $('wakeBtn')?.addEventListener('click', () => $('enableToggle').click());
}

// ---- Copy and image ----

/** Show a short answer on a button, then its own label again. */
function flashLabel(button, text, label) {
  button.textContent = text;
  setTimeout(() => { button.textContent = label; }, 2000);
}

/**
 * Copy detection report to clipboard
 */
async function copyReport() {
  try {
    await navigator.clipboard.writeText(generateReport());
    flashLabel($('copyBtn'), 'Copied', 'Copy');
  } catch (error) {
    console.error('[Scrappey] Copy failed:', error);
    flashLabel($('copyBtn'), 'Failed', 'Copy');
  }
}

/**
 * Save the web, with every detection written out below it, as an image
 */
async function takeScreenshot() {
  const btn = $('screenshotBtn');
  const found = currentDetections;
  btn.textContent = 'Saving';
  btn.disabled = true;

  try {
    const canvas = await html2canvas($('app'), {
      backgroundColor: '#06201F',
      scale: 2,
      logging: false,
      onclone: copy => {
        const style = copy.createElement('style');
        style.textContent = '* { animation: none !important; transition: none !important; }';
        copy.head.append(style);
        copy.documentElement.classList.add('capture');
        copy.getElementById('web').classList.remove('listing');
        copy.getElementById('webList').hidden = true;
        copy.getElementById('siteUrl').textContent = new URL(currentTabUrl).hostname;
        const body = copy.getElementById('sheetBody');
        if (found.length) body.innerHTML = found.map(catchHtml).join('');
        const credit = copy.createElement('p');
        credit.className = 'capture-credit';
        credit.textContent = 'Scrappey Bot Detector, scrappey.com';
        body.append(credit);
      }
    });
    const host = new URL(currentTabUrl).hostname.replace(/[^a-z0-9]/gi, '_').slice(0, 30);
    const time = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `scrappey-detections_${host}_${time}.png`;
    link.click();
    flashLabel(btn, 'Saved', 'Image');
  } catch (error) {
    console.error('[Scrappey] Screenshot failed:', error);
    flashLabel(btn, 'Failed', 'Image');
  }
  btn.disabled = view !== 'done';
}

/**
 * Generate a text report of detections
 */
function generateReport() {
  const lines = [
    '# Scrappey Bot Detector Report',
    `URL: ${currentTabUrl}`,
    `Date: ${new Date().toISOString()}`,
    `Total Detections: ${currentDetections.length}`,
    ''
  ];
  
  if (currentDetections.length === 0) {
    lines.push('No protections detected on this page.');
  } else {
    lines.push('## Detected Protections\n');
    
    currentDetections.forEach((d, i) => {
      lines.push(`### ${i + 1}. ${d.name}`);
      lines.push(`- Category: ${d.category}`);
      lines.push(`- Confidence: ${d.confidence}%`);
      if (d.matches && d.matches.length > 0) {
        lines.push(`- Evidence: ${d.matches.map(m => `${m.type} ${m.rule}`).join(', ')}`);
      }
      lines.push('');
    });
    
    lines.push('---');
    lines.push('Made with Scrappey Bot Detector: https://scrappey.com');
  }
  
  return lines.join('\n');
}

/**
 * Settings Panel Functions
 */
function openSettings() {
  $('settingsPanel').hidden = false;
  $('closeSettings').focus();
}

function closeSettings() {
  $('settingsPanel').hidden = true;
  $('settingsBtn').focus();
}

async function loadSettings() {
  try {
    const result = await chrome.storage.local.get([
      'scrappey_enabled',
      'scrappey_show_fingerprinting',
      'scrappey_api_key'
    ]);
    
    // Apply settings to UI
    const enableToggle = document.getElementById('enableToggle');
    if (enableToggle) {
      enableToggle.checked = result.scrappey_enabled !== false;
    }
    
    const showFingerprinting = document.getElementById('showFingerprinting');
    if (showFingerprinting) {
      showFingerprinting.checked = result.scrappey_show_fingerprinting !== false;
    }
    
    const autoScan = document.getElementById('autoScan');
    if (autoScan) {
      autoScan.checked = await chrome.permissions.contains(ALL_SITES);
    }
    
    const apiKeyInput = document.getElementById('apiKeyInput');
    if (apiKeyInput && result.scrappey_api_key) {
      apiKeyInput.value = result.scrappey_api_key;
    }
    
  } catch (error) {
    console.error('[Scrappey] Error loading settings:', error);
  }
}

async function saveSettings() {
  try {
    await chrome.storage.local.set({
      scrappey_show_fingerprinting: document.getElementById('showFingerprinting')?.checked ?? true
    });
  } catch (error) {
    console.error('[Scrappey] Error saving settings:', error);
  }
}

/**
 * Automatic scanning needs access to all sites. Chrome asks the user, and may close the
 * popup while it does, so the background listens for the answer too.
 */
async function handleAutoScanChange(e) {
  const box = e.target;
  try {
    if (box.checked) {
      box.checked = await chrome.permissions.request(ALL_SITES);
    } else {
      await chrome.permissions.remove(ALL_SITES);
    }
    autoScanOn = box.checked;
    render();
  } catch (error) {
    console.error('[Scrappey] Error changing site access:', error);
    box.checked = !box.checked;
  }
}

async function handleToggleChange(e) {
  const enabled = e.target.checked;
  
  try {
    await chrome.storage.local.set({ scrappey_enabled: enabled });
    
    // Pages loaded while it was off have to be scanned now.
    if (enabled) await scan();
    else await loadDetections();
  } catch (error) {
    console.error('[Scrappey] Error toggling extension:', error);
  }
}

/**
 * Scrappey API Functions
 */
async function saveApiKey() {
  const input = document.getElementById('apiKeyInput');
  const btn = document.getElementById('saveApiKey');
  
  if (!input || !btn) return;
  
  const apiKey = input.value.trim();
  
  if (!apiKey) {
    showApiStatus('Please enter an API key', 'error');
    return;
  }
  
  btn.disabled = true;
  btn.textContent = 'Saving...';
  
  try {
    await chrome.storage.local.set({ scrappey_api_key: apiKey });
    
    btn.textContent = 'Saved!';
    showApiStatus('API key saved successfully', 'success');
    
    // Check balance with new key
    await checkScrappeyBalance();
    
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = 'Save';
    }, 2000);
    
  } catch (error) {
    console.error('[Scrappey] Error saving API key:', error);
    btn.disabled = false;
    btn.textContent = 'Save';
    showApiStatus('Failed to save API key', 'error');
  }
}

async function checkScrappeyBalance() {
  const balanceEl = document.getElementById('apiBalance');
  const statusEl = document.getElementById('apiStatus');
  
  try {
    const result = await chrome.storage.local.get(['scrappey_api_key']);
    const apiKey = result.scrappey_api_key;
    
    if (!apiKey) {
      if (balanceEl) balanceEl.textContent = '--';
      if (statusEl) {
        statusEl.textContent = 'No API key configured';
        statusEl.className = 'api-status muted';
      }
      return;
    }
    
    if (balanceEl) balanceEl.textContent = '...';
    if (statusEl) {
      statusEl.textContent = 'Checking...';
      statusEl.className = 'api-status';
    }
    
    // Call Scrappey API to check balance (GET request)
    const response = await fetch(`${SCRAPPEY_API_BASE}/balance?key=${encodeURIComponent(apiKey)}`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' }
    });
    
    const data = await response.json();
    
    if (data.error) {
      if (balanceEl) balanceEl.textContent = '--';
      showApiStatus(data.error, 'error');
    } else if (data.balance !== undefined) {
      if (balanceEl) balanceEl.textContent = `${data.balance} credits`;
      showApiStatus('Connected', 'success');
    } else if (data.credits !== undefined) {
      if (balanceEl) balanceEl.textContent = `${data.credits} credits`;
      showApiStatus('Connected', 'success');
    } else if (data.remaining !== undefined) {
      if (balanceEl) balanceEl.textContent = `${data.remaining} remaining`;
      showApiStatus('Connected', 'success');
    } else {
      // API responded - check for success indicator
      if (balanceEl) balanceEl.textContent = 'Active';
      showApiStatus('API key valid', 'success');
    }
    
  } catch (error) {
    console.error('[Scrappey] Error checking balance:', error);
    if (balanceEl) balanceEl.textContent = '--';
    showApiStatus('Could not connect to API', 'error');
  }
}

function showApiStatus(message, type) {
  const statusEl = document.getElementById('apiStatus');
  if (statusEl) {
    statusEl.textContent = message;
    statusEl.className = `api-status ${type || ''}`;
  }
}

/**
 * Utility Functions
 */
function escapeHtml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(text).replace(/[&<>"']/g, c => entities[c]);
}

// The background found something new on this tab
chrome.runtime.onMessage.addListener(message => {
  if (message.type === 'DETECTION_UPDATE' && message.tabId === currentTabId) loadDetections();
});
