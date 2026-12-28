# Wellthy

Family health records: lab results and trends, medicines, dental (tooth chart, treatments, aligners), repeat tests, appointments, sharing, a doctor visit summary and an emergency card. Static app, no build step. Records are encrypted in the browser, and the server cannot read them.

Run it: `python3 -m http.server 8000` in this folder, then open http://localhost:8000. It must be served over http(s).

| Files | What |
|---|---|
| `config.js` | The only place that names addresses, the database and the app |
| `app.js`, `ui.js`, `forms.js`, `*-ui.js`, `chart.js`, `teeth.js` | Screens |
| `health.js`, `dental.js`, `catalog.js`, `extract.js` | Rules with no screen: dates, units, trends, reading a report's text, removing personal details |
| `crypto.js`, `store.js` | Keys and encryption; loading, saving, sharing, the offline copy |
| `supabase/` | Database schema, server functions, schedule |
| `admin.html`, `admin.js` | Totals and switches at /admin |

Tests: `node --test tests/*.test.js`. The database tests need Postgres 15 or later and `WELLTHY_TEST_DB=postgres://user:password@localhost/postgres`; without it they are skipped. `tests/browser-server.mjs` serves the app with a stand-in for Supabase, for browser tests.

Rules to keep: nothing imports from outside this folder; high and low come only from the lab's printed range; AI gets only what the person approved; emails never mention health. When you change an app file, raise `C` in `sw.js`.

See `SETUP.md`, `SEPARATION.md` and `BREACH-PLAN.md`.
