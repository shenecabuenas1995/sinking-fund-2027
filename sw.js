// The app moved to https://2027-ets-sinking-fund.vercel.app — this worker removes the old saved copy and sends open pages there.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('https://2027-ets-sinking-fund.vercel.app/' + new URL(c.url).hash);
})()));
