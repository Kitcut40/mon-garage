/* Mon Garage — service worker : fonctionnement hors ligne + vérification quotidienne */
const VERSION = '1.0.0';
const CACHE = 'mon-garage-' + VERSION;
const FILES = [
  './',
  './index.html',
  './styles.css',
  './core.js',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.png'
];

importScripts('./core.js');

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('mon-garage-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

// Hors ligne d'abord : l'appli s'ouvre même sans réseau
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => req.mode === 'navigate' ? caches.match('./index.html') : undefined);
    })
  );
});

// ---------- Vérification en arrière-plan (si Android l'autorise) ----------
function idbGet(store, key) {
  return new Promise((resolve) => {
    const open = indexedDB.open('mon-garage', 1);
    open.onupgradeneeded = () => { open.result.createObjectStore('kv'); open.result.createObjectStore('photos'); };
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      try {
        const tx = open.result.transaction(store, 'readonly');
        const r = tx.objectStore(store).get(key);
        r.onsuccess = () => resolve(r.result || null);
        r.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    };
  });
}
function idbPut(store, key, val) {
  return new Promise((resolve) => {
    const open = indexedDB.open('mon-garage', 1);
    open.onerror = () => resolve();
    open.onsuccess = () => {
      try {
        const tx = open.result.transaction(store, 'readwrite');
        tx.objectStore(store).put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    };
  });
}

async function dailyCheck() {
  const state = await idbGet('kv', 'state');
  if (!state || !state.vehicles || !state.vehicles.length) return;
  if (state.settings && state.settings.notifications === false) return;
  const today = GarageCore.todayISO();
  const lastNotif = await idbGet('kv', 'lastNotif');
  if (lastNotif === today) return;
  const items = GarageCore.attentionItems(state, today).filter(i => i.st.level === 'late' || i.st.level === 'soon');
  if (!items.length) return;
  const late = items.filter(i => i.st.level === 'late').length;
  const soon = items.length - late;
  const parts = [];
  if (late) parts.push(late + ' en retard');
  if (soon) parts.push(soon + ' bientôt');
  const first = items.slice(0, 3).map(i => '• ' + i.vehicle.name + ' : ' + i.item.name).join('\n');
  await self.registration.showNotification('Mon Garage — ' + parts.join(', '), {
    body: first,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'mon-garage-daily',
    data: { url: './#/todo' }
  });
  await idbPut('kv', 'lastNotif', today);
}

self.addEventListener('periodicsync', event => {
  if (event.tag === 'garage-check') event.waitUntil(dailyCheck());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) { if ('focus' in c) { c.navigate(url); return c.focus(); } }
      return self.clients.openWindow(url);
    })
  );
});
