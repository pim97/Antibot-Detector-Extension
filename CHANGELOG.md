# Changelog

## 2.1.1 - 2026-12-29

### Changed
- Clearer name and summary: "Scrappey: Anti-Bot & CAPTCHA Detector".

## 2.1.0 - 2026-12-29

### Changed
- New popup: the protections of a page are caught in Tealy's web, the surest ones closest to Tealy. Click one to see
  its evidence. Pages with many protections also have a list view.
- The buttons stay in view however much is found. Settings fill the popup.
- The Image button saves the web with every detection and its evidence written out below it.
- Everything can be reached with the keyboard, and animations follow the "reduce motion" setting of the system.

### Fixed
- Pages that Chrome keeps closed to extensions no longer look like pages without protections.
- A 404 or 500 is no longer described as a refusal.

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
