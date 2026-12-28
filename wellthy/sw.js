// Keeps the app's own files for offline use. Newest first: the network wins when there is one. Records are never stored here.
const C = 'wellthy-v6', SHARED = 'wellthy-shared';
const F = ['app.html', 'styles.css', 'app.js', 'config.js', 'store.js', 'crypto.js', 'recovery.js', 'ui.js', 'health.js', 'catalog.js', 'chart.js', 'extract.js', 'prescribe.js', 'ocr.js', 'forms.js', 'dental.js', 'teeth.js', 'dental-ui.js', 'home-ui.js', 'records-ui.js', 'meds-ui.js', 'rx-ui.js', 'plan-ui.js', 'report-ui.js', 'share-ui.js', 'export-ui.js', 'settings-ui.js',
  'vendor/supabase.js', 'vendor/qrcode.mjs', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'fonts/inter.woff2', 'fonts/poppins-600.woff2', 'fonts/poppins-700.woff2', 'brand/logo.png', 'brand/logo-reverse.png', 'brand/logo-word.png', 'brand/logo-reverse-word.png', 'brand/logo-mark.png', 'brand/logo-mark-reverse.png', 'brand/icon-192.png', 'privacy.html', 'landing.css', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('wellthy-') && x !== C && x !== SHARED).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  // A report shared from WhatsApp or Files. It waits here until the person unlocks, and the app then removes it (see report-ui.js).
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) return e.respondWith((async () => {
    const f = (await e.request.formData()).get('file'); if (f && f.size <= 25e6) await (await caches.open(SHARED)).put('file', new Response(f, { headers: { 'content-type': f.type || 'application/pdf', 'x-at': String(Date.now()) } }));
    return Response.redirect('app.html#/report', 303);
  })());
  if (e.request.method !== 'GET' || /\/admin/.test(u.pathname)) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok && !u.search) { const x = r.clone(); caches.open(C).then(c => c.put(e.request, x)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
