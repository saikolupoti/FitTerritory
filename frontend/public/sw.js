// Only for notifications. It stores nothing and never answers requests, so the app itself
// always loads the same way with or without it.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data.json(); } catch { /* shown with the general text below */ }
  event.waitUntil(self.registration.showNotification(message.title || 'FitTerritory', {
    body: message.body || 'Something happened to your land.',
    icon: '/icons/icon-192.png', badge: '/icons/favicon.png', data: { url: message.url || '/alerts' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const open = windows.find((client) => new URL(client.url).origin === url.origin);
    // The app decides when to move: it must not leave a walk that is being recorded.
    if (open) { open.postMessage({ open: url.pathname + url.search }); return open.focus(); }
    return self.clients.openWindow(url.href);
  }));
});
