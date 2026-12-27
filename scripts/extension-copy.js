'use strict';
/** A temporary copy of the extension that already has access to all sites: a test cannot answer Chrome's question. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function extensionWithAllSites() {
  const root = path.join(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-detector-extension-'));
  for (const name of ['background.js', 'popup.html', 'popup.css', 'popup.js', 'lib', 'modules', 'detectors', 'assets', 'icons']) {
    fs.cpSync(path.join(root, name), path.join(dir, name), { recursive: true });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  manifest.host_permissions = manifest.optional_host_permissions;
  delete manifest.optional_host_permissions;
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

module.exports = { extensionWithAllSites };
