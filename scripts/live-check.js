'use strict';
/**
 * Loads the extension in Chromium and checks its detections on real sites.
 *   npm run live            all sites in live-sites.json
 *   npm run live -- nike    only addresses that contain "nike"
 * A miss is a reason to look, not proof of a broken rule: sites change vendor.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const { extensionWithAllSites } = require('./extension-copy.js');

const root = extensionWithAllSites();
const filter = process.argv[2] || '';
const sites = require('./live-sites.json').filter(site => site.url.includes(filter));
const PARALLEL = 8;

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-detector-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });
  let failed = 0;
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => ready);

    const check = async site => {
      const page = await context.newPage();
      let error = '';
      try {
        await page.goto(site.url, { waitUntil: 'load', timeout: 30000 }).catch(e => { error = e.message.split('\n')[0]; });
        await page.waitForTimeout(7000);
        const marker = `scan-${Math.random()}`;
        await page.evaluate(m => { document.title = m; }, marker);
        const result = await worker.evaluate(async title => {
          const [tab] = await chrome.tabs.query({ title });
          await scanTab(tab.id);
          return { status: tabs.get(tab.id).status, detections: detectionsFor(tab.id) };
        }, marker);
        const found = result.detections.filter(d => d.type !== 'fingerprint').map(d => d.id);
        const ok = site.clean ? !found.length : site.expect.every(id => found.includes(id));
        if (!ok) failed++;
        console.log(`${ok ? 'ok  ' : 'MISS'} ${result.status} ${site.url}`);
        for (const d of result.detections) {
          console.log(`       ${d.id} ${d.confidence}%  ${d.matches.map(m => `${m.type}:${m.rule}`).join('  ').slice(0, 170)}`);
        }
        if (!ok) console.log(`       expected ${site.clean ? 'nothing' : site.expect.join(', ')}`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${site.url}: ${error || e.message.split('\n')[0]}`);
      } finally {
        await page.close().catch(() => {});
      }
    };

    const queue = [...sites];
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (queue.length) await check(queue.shift());
    }));
  } finally {
    await context.close();
    for (const dir of [profile, root]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`\n${sites.length - failed} of ${sites.length} as expected`);
  process.exitCode = failed ? 1 : 0;
})();
