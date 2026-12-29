# Scrappey Bot Detector

<p align="center">
  <img src="assets/tealy-idle.svg" alt="Tealy" width="100">
</p>

<p align="center">
  <strong>See what anti-bot protections any website is using</strong>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/scrappey-bot-detector/dkjeohgmjalaofokjnkllihjhcaolllh">Chrome Web Store</a> · 
  <a href="https://scrappey.com">Scrappey.com</a> · 
  <a href="https://docs.scrappey.com">Documentation</a> · 
  <a href="https://discord.gg/scrappey">Discord</a>
</p>

---

## What It Does

Scrappey Bot Detector scans websites and shows you:

- **Anti-Bot Systems** — Cloudflare, Akamai, DataDome, HUMAN (PerimeterX), Kasada, Imperva, AWS WAF, F5, Vercel, Anubis, etc.
- **CAPTCHAs** — reCAPTCHA, hCaptcha, Turnstile, Arkose Labs, GeeTest, Friendly Captcha, ALTCHA, etc.
- **Fingerprinting** — Canvas, WebGL, Audio, Fonts, WebRTC, Battery API, and more

Each detection shows what triggered it (cookies, requests, headers, page elements, etc.) with confidence scores.

## Installation

### Option 1: Install from Chrome Web Store (Recommended)

1. Visit the [Chrome Web Store page](https://chromewebstore.google.com/detail/scrappey-bot-detector/dkjeohgmjalaofokjnkllihjhcaolllh)
2. Click **Add to Chrome**
3. Click the extension icon to start detecting

### Option 2: Manual Installation

1. Download or clone this repository
2. Open `chrome://extensions/` in Chrome
3. Enable **Developer Mode** (top-right toggle)
4. Click **Load unpacked** and select this folder
5. Click the extension icon to start detecting

## Usage

1. Visit any website
2. Click the Scrappey icon in your toolbar
3. Click a protection in Tealy's web to see its confidence and what gave it away. The list button shows them all in rows

### Settings

- **Scan pages automatically** — Off by default: a page is scanned when you click the icon. When you turn it on, Chrome asks for access to all sites, and response headers and fingerprinting are checked too
- **Show Fingerprinting** — Watch for fingerprinting while scanning automatically. While this is off, the extension changes nothing in the page
- **Scrappey API Key** — Optional, shows your account balance

## Detection Methods

| Method | Rule list | Examples |
|--------|-----------|----------|
| Cookies | `cookies` | `cf_clearance`, `datadome`, `_px3` |
| Response headers | `headers` | `cf-mitigated: challenge`, `x-datadome` |
| Requests | `hosts`, `urls` | `captcha-delivery.com`, `/_Incapsula_Resource` |
| Page elements | `dom` | CAPTCHA containers, challenge frames |
| Global variables | `globals` | `KPSDK`, `turnstile` |
| Page code and block pages | `content` | Inline scripts, vendor block pages |
| API calls | `jsHooks` | Canvas, WebGL and audio readouts |

The confidence is the score of the best piece of evidence, plus 3 points for each further one. Under 50% nothing is
shown. A site that only uses a vendor's CDN is not reported.

## Adding a Detector

Create `detectors/<antibot|captcha|fingerprint>/detect-<id>.json` and add the ID to `detectors/index.json`:

```json
{
  "detector": { "id": "my-detector", "label": "My Protection", "active": true, "type": "antibot" },
  "meta": { "vendorUrl": "https://vendor.example", "icon": "vendor-default.png", "color": "#14B8A6" },
  "info": "One sentence about the product.",
  "patterns": {
    "cookies": [{ "match": "my_cookie", "score": 95, "note": "Session cookie" }],
    "hosts": [{ "match": "cdn.vendor.example", "score": 100, "note": "Script host" }]
  }
}
```

- `cookies` and `headers` match the full name. Add `"prefix": true` for the start of a name, and `"value"` to a header
  to check its value too.
- `hosts` matches the host and its subdomains. `urls` matches part of the address without its query; add
  `"query": true` to include the query.
- `content` reads inline scripts. With `"blockPage": true` it reads the visible text, and only on block pages.
- `"regex": true` turns any `match` into a regular expression.
- Give 100 only to evidence that no other product can produce.

## Development

```
npm install
npx playwright install chromium
npm test             # rules and matching
npm run live         # loads the extension in Chromium and checks it on real sites
npm run build        # writes the store package to dist/
```

`scripts/live-sites.json` lists real sites and what should be found on them. Run it before every release: a miss means
that a site changed its protection or that a vendor changed its signature.

## Privacy

- All detection happens locally in your browser
- The page address, its status code and the matched rules are kept on your device until the tab or browser closes. Cookie values are never stored
- No data is sent anywhere (except optional Scrappey API balance check)
- Open source — audit the code yourself

## Links

- [Chrome Web Store](https://chromewebstore.google.com/detail/scrappey-bot-detector/dkjeohgmjalaofokjnkllihjhcaolllh) — Install the extension
- [Scrappey.com](https://scrappey.com) — Web data API
- [Documentation](https://docs.scrappey.com) — API guides and tutorials
- [Discord](https://discord.gg/scrappey) — Community support

---

<p align="center">
  Made by <a href="https://scrappey.com">Scrappey</a>
</p>
