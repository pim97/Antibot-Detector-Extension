'use strict';
/** Packs the files the extension needs into dist/ for the Chrome Web Store. */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const { version } = require('../manifest.json');
const files = ['manifest.json', 'background.js', 'popup.html', 'popup.css', 'popup.js',
  'lib', 'modules', 'detectors', 'assets', 'icons', 'LICENSE'];
const zip = path.join(root, 'dist', `scrappey-bot-detector-${version}.zip`);

fs.mkdirSync(path.dirname(zip), { recursive: true });
fs.rmSync(zip, { force: true });
// bsdtar ships with Windows and macOS and writes zip files.
const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
execFileSync(tar, ['-a', '-c', '-f', zip, ...files], { cwd: root, stdio: 'inherit' });
console.log(zip);
