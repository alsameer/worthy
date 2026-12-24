const C='worthy-v19',F=['./','index.html','app.html','landing.css','styles.css','app.js','calc.js','zakat.js','zakat-ui.js','insurance.js','insurance-ui.js','logins-ui.js','iam.js','iam-ui.js','support.js','support-ui.js','catalog.js','vault.js','sync.js','flags.js','stats.js','excel.js','vendor/exceljs.min.js','config.js','vendor/supabase.js','icon.svg','brand.css','brand/logo-full.png','brand/logo-full-reverse.png','brand/logo-mark.svg','brand/logo-mark-reverse.svg','brand/icon-192.png','brand/icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.origin!==location.origin||/^\/admin/.test(u.pathname))return;
e.respondWith(fetch(e.request).then(r=>{const x=r.clone();caches.open(C).then(c=>c.put(e.request,x));return r}).catch(()=>caches.match(e.request)))});
