# Changelog

## 2.0.0 - 2026-12-27

### Added
- 37 new protections, including Turnstile as its own entry, Vercel, Anubis, DDoS-Guard, Azure WAF, Fastly,
  EdgeOne, Radware, Queue-it, Fingerprint, Forter, Sift, ALTCHA, MTCaptcha, Yandex SmartCaptcha and more.
- Response headers and network requests now count as evidence, so protections without a script in the page are found.
- The popup shows the HTTP status when a page was refused or challenged.

### Changed
- All rules were rewritten. A cookie or header name has to match in full, a host has to be the vendor's own, and a
  vendor name in the text of an article no longer counts.
- The toolbar number counts anti-bot systems and CAPTCHAs, not fingerprinting.
- Fingerprinting is reported for patterns of use, not for a single read of the user agent.
- Clicking the icon still scans only that page. "Scan pages automatically" is a new choice in Settings, and Chrome asks
  for access to all sites only when you turn it on. Response headers and fingerprinting need it.
- Results follow the tab, so an old result is never shown for a new visit. Cache settings were removed.

### Fixed
- The on/off switch and "Show Fingerprinting" now do what they say.
- F5 was reported on any site with a cookie that has "ts" in its name.
- Results were lost when Chrome put the extension to sleep.

### Removed
- Storage, crypto, CSS, IndexedDB, performance and orientation fingerprint entries: normal pages use these all the time.
