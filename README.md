# Worthy (MVP)
Static PWA, no build step. Run: `cd worthy && python3 -m http.server 8000` then open http://localhost:8000 (must be served over http(s) for WebCrypto/IndexedDB).
Files: index.html (marketing home page, landing.css), app.html (the app and login), app.js (UI), calc.js (valuation), catalog.js (asset/liability catalogue), vault.js (encrypted storage), sw.js, manifest.

## Zakat module
Optional (Settings, Optional modules). Files: `zakat.js` (pure rules, calculation, plan and overlap logic), `zakat-ui.js` (screens and actions). Tests: `npm test` (Node 20+, no dependencies).
Zakat calculation belongs to a version; distribution plans are separate records that can be linked to a version and never overlap in dates. Zakat data is stored with the settings record, so it is encrypted and synced like the rest.

Brand and style: see STYLE-GUIDE.md (visual: brand.html).

## Wellthy
The health app, in `wellthy/`. It is a separate app with its own address (wellthy.worthy.co.in), database schema and keys, and shares only the login. It must not import from outside its folder, and nothing here may import from it. Start with `wellthy/README.md`.
