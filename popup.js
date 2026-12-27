/**
 * Scrappey Bot Detector - Popup Script
 * Unique spider-themed dashboard with Scrappey API integration
 */

// Global state
let currentDetections = [];
let isScanning = false;
let currentTabId = null;
let currentTabUrl = '';

// Scrappey API Configuration
const SCRAPPEY_API_BASE = 'https://publisher.scrappey.com/api/v1';

const ALL_SITES = { origins: ['http://*/*', 'https://*/*'] };

/**
 * Initialize the popup
 */
document.addEventListener('DOMContentLoaded', async () => {
  // Initialize UI elements
  initializeEventListeners();
  
  document.getElementById('version').textContent = `v${chrome.runtime.getManifest().version}`;
  
  // Load settings
  await loadSettings();
  
  // Get current tab and load detections
  await loadCurrentTab();
  
  // Check Scrappey API status if key is configured
  await checkScrappeyBalance();
});

/**
 * Initialize all event listeners
 */
function initializeEventListeners() {
  // Main toggle
  const enableToggle = document.getElementById('enableToggle');
  enableToggle?.addEventListener('change', handleToggleChange);
  
  // Settings panel
  document.getElementById('settingsBtn')?.addEventListener('click', openSettings);
  document.getElementById('closeSettings')?.addEventListener('click', closeSettings);
  document.getElementById('settingsOverlay')?.addEventListener('click', closeSettings);
  
  // Action buttons
  document.getElementById('copyBtn')?.addEventListener('click', copyReport);
  document.getElementById('screenshotBtn')?.addEventListener('click', takeScreenshot);
  document.getElementById('rescanBtn')?.addEventListener('click', rescanPage);
  
  // Settings controls
  document.getElementById('showFingerprinting')?.addEventListener('change', saveSettings);
  document.getElementById('autoScan')?.addEventListener('change', handleAutoScanChange);
  
  // API Key
  document.getElementById('saveApiKey')?.addEventListener('click', saveApiKey);
  document.getElementById('checkBalance')?.addEventListener('click', checkScrappeyBalance);
}

/**
 * Load current tab information and detections
 */
async function loadCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    
    currentTabId = tab.id;
    currentTabUrl = tab.url;
    
    // Update UI with tab info
    updateTabInfo(tab);
    
    if (!/^https?:\/\//.test(tab.url || '')) {
      updateStatus('Cannot scan this page');
      return;
    }
    
    // Start scanning animation
    setMascotState('scanning');
    updateStatus('Scanning...');
    
    await loadDetections('RUN_DETECTION');
    
  } catch (error) {
    console.error('[Scrappey] Error loading tab:', error);
    updateStatus('Error loading page');
  }
}

/**
 * Update tab information display
 */
function updateTabInfo(tab) {
  const faviconEl = document.getElementById('siteFavicon');
  const urlEl = document.getElementById('siteUrl');
  
  if (faviconEl && tab.favIconUrl) {
    faviconEl.src = tab.favIconUrl;
    faviconEl.style.display = 'block';
  } else if (faviconEl) {
    faviconEl.style.display = 'none';
  }
  
  if (urlEl) {
    try {
      const url = new URL(tab.url);
      urlEl.textContent = url.hostname + (url.pathname !== '/' ? url.pathname : '');
    } catch {
      urlEl.textContent = tab.url || 'Unknown';
    }
  }
}

/**
 * Show the detections of the current tab
 */
async function loadDetections(type = 'GET_DETECTIONS') {
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type, tabId: currentTabId });
  } catch (error) {
    console.error('[Scrappey] Error loading detections:', error);
  }

  currentDetections = response?.detections || [];
  renderDetections(currentDetections);
  updateStats(currentDetections);

  document.getElementById('scanNote').hidden = !response || response.autoScan;

  const count = currentDetections.length;
  setMascotState(count ? 'found' : 'idle');
  if (!response) {
    updateStatus('Scan failed');
  } else if (!response.enabled) {
    updateStatus('Disabled');
  } else if (!response.scanned) {
    updateStatus('Not scanned yet');
  } else if (response.status >= 400) {
    // An error status usually means that the page itself was refused.
    updateStatus(`HTTP ${response.status}: page refused or challenged`);
  } else {
    updateStatus(count ? `Found ${count} item${count > 1 ? 's' : ''}` : 'No protections detected');
  }
}

/**
 * Update mascot state (idle, scanning, found)
 */
function setMascotState(state) {
  const mascot = document.getElementById('tealyMascot');
  const logo = document.getElementById('tealyLogo');
  
  if (!mascot) return;
  
  // Remove existing state classes
  mascot.classList.remove('scanning', 'found');
  
  // Set mascot image based on state
  switch (state) {
    case 'scanning':
      mascot.src = 'assets/tealy-scanning.svg';
      mascot.classList.add('scanning');
      break;
    case 'found':
      mascot.src = 'assets/tealy-found.svg';
      mascot.classList.add('found');
      break;
    default:
      mascot.src = 'assets/tealy-idle.svg';
  }
  
  // Update logo too
  if (logo) {
    logo.src = mascot.src;
  }
}

/**
 * Update status text
 */
function updateStatus(text) {
  const statusEl = document.querySelector('.status-text');
  if (statusEl) {
    statusEl.textContent = text;
  }
}

/**
 * Update statistics cards
 */
function updateStats(detections) {
  const stats = { antibot: 0, captcha: 0, fingerprint: 0 };
  detections.forEach(d => { stats[d.type]++; });
  
  document.getElementById('antibotCount').textContent = stats.antibot;
  document.getElementById('captchaCount').textContent = stats.captcha;
  document.getElementById('fingerprintCount').textContent = stats.fingerprint;
  
  // Update status card
  const statusCard = document.getElementById('statusCard');
  const statusText = document.getElementById('statusText');
  const total = detections.length;
  // Fingerprinting alone does not block anyone, so it does not raise the level.
  const protections = stats.antibot + stats.captcha;
  
  statusCard.classList.remove('warning', 'danger');
  
  if (protections === 0) {
    statusText.textContent = 'Clean';
  } else if (protections <= 2) {
    statusText.textContent = 'Low';
    statusCard.classList.add('warning');
  } else {
    statusText.textContent = 'High';
    statusCard.classList.add('danger');
  }
  
  // Update results count
  document.getElementById('resultsCount').textContent = `${total} found`;
}

/**
 * Render detection cards
 */
function renderDetections(detections) {
  const container = document.getElementById('resultsList');
  const emptyState = document.getElementById('emptyState');
  
  if (!container) return;
  
  // Clear existing cards (keep empty state)
  const existingCards = container.querySelectorAll('.detection-card');
  existingCards.forEach(card => card.remove());
  
  if (detections.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }
  
  emptyState.classList.add('hidden');
  
  detections.forEach(detection => {
    const card = createDetectionCard(detection);
    container.appendChild(card);
  });
}

/**
 * Format detection reasons into readable HTML
 */
function formatDetectionReasons(matches) {
  if (!matches || matches.length === 0) {
    return '<div class="reason-item">No specific triggers recorded</div>';
  }
  
  // Group matches by type for cleaner display
  const grouped = {};
  matches.forEach(match => {
    const type = match.type || 'other';
    if (!grouped[type]) {
      grouped[type] = [];
    }
    grouped[type].push(match);
  });
  
  // User-friendly type names and icons
  const typeInfo = {
    'cookie': { name: 'Cookie Found', icon: '🍪', description: 'A tracking cookie was detected' },
    'url': { name: 'Script Loaded', icon: '📜', description: 'A protection script was loaded' },
    'content': { name: 'Page Content', icon: '📄', description: 'Protection code found in page' },
    'dom': { name: 'Page Element', icon: '🔲', description: 'A CAPTCHA or challenge element exists' },
    'window': { name: 'Browser Variable', icon: '🌐', description: 'Protection variable detected in browser' },
    'js_hook': { name: 'API Monitoring', icon: '🎣', description: 'Browser API is being monitored' },
    'header': { name: 'HTTP Header', icon: '📨', description: 'Protection header detected' }
  };
  
  let html = '';
  
  for (const [type, typeMatches] of Object.entries(grouped)) {
    const info = typeInfo[type] || { name: type, icon: '🔍', description: 'Detection trigger' };
    
    typeMatches.forEach(match => {
      const rule = match.rule || match.description || 'Unknown trigger';
      const shortRule = rule.length > 50 ? rule.substring(0, 47) + '...' : rule;
      
      html += `
        <div class="reason-item">
          <span class="reason-icon">${info.icon}</span>
          <div class="reason-content">
            <span class="reason-type">${escapeHtml(info.name)}</span>
            <span class="reason-detail" title="${escapeHtml(rule)}">${escapeHtml(shortRule)}</span>
          </div>
        </div>
      `;
    });
  }
  
  return html;
}

/**
 * What a detection means for the visitor, by category. The rule file describes the product.
 */
const CATEGORY_IMPACT = {
  antibot: 'Automated visits may be challenged, slowed down or refused.',
  captcha: 'Visitors may have to complete a challenge before they can continue.',
  fingerprint: 'These details can help recognise a device, even without cookies.'
};

/**
 * Create a detection card element
 */
function createDetectionCard(detection) {
  const card = document.createElement('div');
  const category = detection.type;
  card.className = `detection-card ${category}`;
  
  const confidence = detection.confidence || 0;
  const confidenceClass = confidence >= 80 ? 'high' : confidence >= 50 ? 'medium' : 'low';
  
  // Get icon path
  const iconPath = detection.icon 
    ? `detectors/icons/${detection.icon}` 
    : 'assets/tealy-idle.svg';
  
  // Get top matches
  const matches = detection.matches || [];
  const displayMatches = matches.slice(0, 3);
  const moreCount = Math.max(0, matches.length - 3);
  
  // Format detection reasons (why it was detected)
  const detectionReasons = formatDetectionReasons(matches);
  
  card.innerHTML = `
    <div class="detection-header">
      <div class="detection-info">
        <div class="detection-icon">
          <img src="${iconPath}" alt="">
        </div>
        <div>
          <div class="detection-name">${escapeHtml(detection.name || 'Unknown')}</div>
          <div class="detection-category">${escapeHtml(detection.category || 'Detection')}</div>
        </div>
      </div>
      <div class="confidence-badge ${confidenceClass}">
        ${confidence}%
      </div>
    </div>
    
    <div class="detection-description">
      <div class="description-item">
        <span class="description-label">What is it?</span>
        <span class="description-text">${escapeHtml(detection.description)}</span>
      </div>
      <div class="description-item">
        <span class="description-label">Impact</span>
        <span class="description-text">${CATEGORY_IMPACT[detection.type]}</span>
      </div>
    </div>
    
    <div class="detection-reasons">
      <div class="reasons-header">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <span>Why was this detected?</span>
      </div>
      <div class="reasons-list">
        ${detectionReasons}
      </div>
    </div>
    
    <div class="detection-footer">
      <div class="detection-matches">
        ${displayMatches.map(m => `<span class="match-tag">${escapeHtml(m.type || 'match')}</span>`).join('')}
        ${moreCount > 0 ? `<span class="match-tag">+${moreCount} more</span>` : ''}
      </div>
      ${detection.website ? `<a href="${escapeHtml(detection.website)}" target="_blank" rel="noopener" class="bypass-btn" title="Open the vendor's website">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
          <polyline points="15 3 21 3 21 9"></polyline>
          <line x1="10" y1="14" x2="21" y2="3"></line>
        </svg>
        About
      </a>` : ''}
    </div>
  `;
  
  return card;
}

/**
 * Rescan the current page
 */
async function rescanPage() {
  const btn = document.getElementById('rescanBtn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="loading-spinner"></span><span>Scanning...</span>';
  }
  
  setMascotState('scanning');
  updateStatus('Rescanning...');
  
  await loadDetections('RUN_DETECTION');
  
  if (btn) {
    btn.disabled = false;
    btn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="23 4 23 10 17 10"></polyline>
        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
      </svg>
      <span>Rescan</span>
    `;
  }
}

/**
 * Copy detection report to clipboard
 */
async function copyReport() {
  const btn = document.getElementById('copyBtn');
  
  const report = generateReport();
  
  try {
    await navigator.clipboard.writeText(report);
    
    // Show success feedback
    if (btn) {
      btn.classList.add('copy-success');
      const originalHtml = btn.innerHTML;
      btn.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        <span>Copied!</span>
      `;
      
      setTimeout(() => {
        btn.classList.remove('copy-success');
        btn.innerHTML = originalHtml;
      }, 2000);
    }
  } catch (error) {
    console.error('[Scrappey] Copy failed:', error);
  }
}

/**
 * Save the popup, with all detections, as an image
 */
async function takeScreenshot() {
  const btn = document.getElementById('screenshotBtn');
  const label = btn.querySelector('span');
  btn.disabled = true;
  label.textContent = 'Capturing...';
  
  try {
    const app = document.getElementById('app');
    const canvas = await html2canvas(app, {
      backgroundColor: '#0C1222',
      scale: 2,
      logging: false,
      width: app.scrollWidth,
      height: app.scrollHeight,
      windowWidth: app.scrollWidth,
      windowHeight: app.scrollHeight,
      // Capture the end state, not the first frame of the fade-in.
      onclone: copy => {
        const style = copy.createElement('style');
        style.textContent = '* { animation: none !important; transition: none !important; }';
        copy.head.append(style);
      }
    });
    const host = new URL(currentTabUrl).hostname.replace(/[^a-z0-9]/gi, '_').slice(0, 30);
    const time = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `scrappey-detections_${host}_${time}.png`;
    link.click();
    label.textContent = 'Saved!';
  } catch (error) {
    console.error('[Scrappey] Screenshot failed:', error);
    label.textContent = 'Failed';
  }
  
  setTimeout(() => {
    btn.disabled = false;
    label.textContent = 'Screenshot';
  }, 2000);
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
  document.getElementById('settingsPanel')?.classList.add('active');
  document.getElementById('settingsOverlay')?.classList.add('active');
}

function closeSettings() {
  document.getElementById('settingsPanel')?.classList.remove('active');
  document.getElementById('settingsOverlay')?.classList.remove('active');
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
    await loadDetections(enabled ? 'RUN_DETECTION' : 'GET_DETECTIONS');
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
