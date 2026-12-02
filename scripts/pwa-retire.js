/* Served at the same /sw.js URL in a QIANS_PWA_DISABLE=1 build. */
const prefix = 'qians-pwa-';

function clearExpirationMetadata() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('workbox-expiration');
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => open.error?.name === 'AbortError' ? resolve() : reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('cache-entries')) {
        db.close();
        resolve();
        return;
      }
      const transaction = db.transaction('cache-entries', 'readwrite');
      const request = transaction.objectStore('cache-entries').openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (cursor.value.cacheName?.startsWith(prefix)) cursor.delete();
        cursor.continue();
      };
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
}

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.allSettled([
      caches.keys().then(names => Promise.all(names.filter(name => name.startsWith(prefix)).map(name => caches.delete(name)))),
      clearExpirationMetadata(),
    ]);
    await self.registration.unregister();
  })());
});
