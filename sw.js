// Wake-up only. A push carries no content: messages are end to end encrypted and stay in the app.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const ios = /iPhone|iPad|iPod/.test(self.navigator.userAgent);
    // Other browsers allow skipping the alert while the app is on screen. iOS requires one every time.
    if (!ios && wins.some((w) => w.visibilityState === 'visible')) return;
    await self.registration.showNotification('Umbra', { body: 'New message', tag: 'umbra-msg', renotify: true, icon: 'icon-192.png', badge: 'icon-192.png' });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.length) return wins[0].focus();
    return self.clients.openWindow('./');
  })());
});
