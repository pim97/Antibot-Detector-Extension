'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../modules/detect-core.js');

const root = path.join(__dirname, '..');
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const index = read('detectors/index.json');
const raw = Object.entries(index.categories).flatMap(([category, { detectors }]) =>
  detectors.map(id => ({ category, id, json: read(`detectors/${category}/detect-${id}.json`) })));
const detectors = raw.map(r => core.normalizeDetector(r.json));
const ids = matches => core.buildDetections(detectors, matches).map(d => d.id);

test('every rule file is listed, valid and has its icon', () => {
  for (const [category, { detectors: listed }] of Object.entries(index.categories)) {
    const files = fs.readdirSync(path.join(root, 'detectors', category)).sort();
    assert.deepStrictEqual(files, listed.map(id => `detect-${id}.json`).sort());
  }
  const lists = ['cookies', 'headers', 'hosts', 'urls', 'content', 'globals', 'dom', 'jsHooks'];
  for (const { category, id, json } of raw) {
    assert.strictEqual(json.detector.id, id);
    assert.strictEqual(json.detector.type, category);
    assert.ok(fs.existsSync(path.join(root, 'detectors/icons', json.meta.icon)), id);
    for (const [key, rules] of Object.entries(json.patterns)) {
      assert.ok(lists.includes(key), `${id}: unknown list ${key}`);
      for (const rule of rules) {
        assert.ok(rule.match || rule.target, `${id}: rule without a match`);
        assert.ok(rule.score > 0 && rule.score <= 100, `${id}: bad score`);
        if (rule.regex) assert.doesNotThrow(() => new RegExp(rule.match), id);
      }
    }
  }
});

test('version is the same everywhere', () => {
  const { version } = read('manifest.json');
  assert.strictEqual(read('package.json').version, version);
});

test('every fingerprint rule has a hook in the page script', () => {
  const hooks = fs.readFileSync(path.join(root, 'modules/page-hooks.js'), 'utf8');
  for (const d of detectors.filter(d => d.type === 'fingerprint')) {
    for (const rule of d.patterns.jsHooks) {
      const [type, name] = rule.target.split(':')[0].split('.');
      assert.ok(hooks.includes(type) && hooks.includes(`'${name}'`), rule.target);
    }
  }
});

test('cookies', () => {
  const of = (...names) => ids(core.matchCookies(detectors, names));
  assert.deepStrictEqual(of('_abck'), ['akamai']);
  assert.deepStrictEqual(of('__cf_bm'), ['cloudflare']);
  assert.deepStrictEqual(of('TS01a2b3c4'), ['f5']);
  assert.deepStrictEqual(of('TS0168b7f2027'), ['f5']);
  assert.deepStrictEqual(of('TSPD_101'), ['f5']);
  assert.deepStrictEqual(of('visid_incap_123'), ['incapsula']);
  assert.deepStrictEqual(of('techaro.lol-anubis-auth'), ['anubis']);
  // 1.0.0 reported F5 for any cookie with "ts" in its name.
  assert.deepStrictEqual(of('consents', 'ts', 'TSession', 'accounts', 'my_abck_x', '_ga'), []);
});

test('headers', () => {
  const of = (name, value = '') => ids(core.matchHeaders(detectors, [{ name, value }]));
  assert.deepStrictEqual(of('CF-Mitigated', 'challenge'), ['cloudflare']);
  assert.deepStrictEqual(of('server', 'cloudflare'), []);
  assert.deepStrictEqual(of('X-Sucuri-ID', '1'), ['sucuri']);
  assert.deepStrictEqual(of('x-kpsdk-ct', 'a'), ['kasada']);
  assert.deepStrictEqual(of('x-cdn', 'Imperva'), ['incapsula']);
  assert.deepStrictEqual(of('x-cdn', 'other'), []);
});

test('requests', () => {
  const of = url => ids(core.matchRequest(detectors, url));
  assert.deepStrictEqual(of('https://js.datadome.co/tags.js'), ['datadome']);
  assert.deepStrictEqual(of('https://abc.edge.sdk.awswaf.com/x/challenge.js'), ['aws-waf']);
  assert.deepStrictEqual(of('https://challenges.cloudflare.com/turnstile/v0/api.js'), ['turnstile']);
  assert.deepStrictEqual(of('https://www.google.com/recaptcha/api.js'), ['recaptcha']);
  assert.deepStrictEqual(of('https://client-api.arkoselabs.com/fc/gt2/public_key/X'), ['funcaptcha']);
  assert.deepStrictEqual(of('https://shop.example/ab12CD34/init.js'), ['perimeterx']);
  assert.deepStrictEqual(of('https://www.booking.com/__challenge_aB1/x/y/challenge.js'), ['aws-waf']);
  assert.deepStrictEqual(of('https://a.example/cdn-cgi/challenge-platform/scripts/jsd/main.js'), ['cloudflare']);
  // The Turnstile widget is not Bot Management on the site.
  assert.deepStrictEqual(of('https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/x'), []);
  // Look-alike hosts and vendor names inside a query are not evidence.
  assert.deepStrictEqual(of('https://notdatadome.co/tags.js'), []);
  assert.deepStrictEqual(of('https://stats.example/hit?u=https://js.datadome.co/tags.js'), []);
  assert.deepStrictEqual(of('https://www.arkoselabs.com/pricing'), []);
  assert.deepStrictEqual(of('data:text/plain,datadome'), []);
});

test('page text only counts on block pages', () => {
  const page = { text: 'Request unsuccessful. Incapsula incident ID: 1-2' };
  assert.deepStrictEqual(ids(core.matchPage(detectors, { ...page, blocked: true })), ['incapsula']);
  assert.deepStrictEqual(ids(core.matchPage(detectors, { ...page, blocked: false })), []);
  assert.strictEqual(core.looksBlocked(403, 'x'.repeat(4000)), true);
  assert.strictEqual(core.looksBlocked(200, 'x'.repeat(4000)), false);
});

test('ordinary property reads are not fingerprinting', () => {
  const of = hooks => ids(core.matchPage(detectors, { hooks }));
  assert.deepStrictEqual(of({ 'Navigator.userAgent': 90, 'Navigator.language': 4, 'Screen.width': 3 }), []);
  assert.deepStrictEqual(of({ 'OfflineAudioContext.startRendering': 1 }), ['audio-fingerprint']);
});

test('confidence, threshold and the fingerprinting switch', () => {
  const both = core.matchCookies(detectors, ['bm_so', 'bm_ss']);
  assert.strictEqual(core.buildDetections(detectors, both)[0].confidence, 93);
  assert.strictEqual(core.buildDetections(detectors, [...both, ...both])[0].confidence, 93);
  const hooks = core.matchPage(detectors, { hooks: { 'Navigator.getBattery': 1 } });
  assert.strictEqual(core.buildDetections(detectors, hooks, { fingerprinting: false }).length, 0);
});
