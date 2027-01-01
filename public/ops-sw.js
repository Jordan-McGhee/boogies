// Phone alerts for ops.boogies-atl.com. Registered there only, when the owner turns alerts on.
// It has no fetch handler on purpose: pages always load from the network, so nobody gets stuck on an old version.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var a = {};
  try { a = e.data.json(); } catch { /* show the plain alert below */ }
  // iOS turns alerts off for an app that gets a push and shows nothing, so always show one.
  var options = { body: a.body || '', icon: '/ops-icon-192.png', data: { link: a.link || '/alerts' } };
  if (a.tag) { options.tag = a.tag; }
  e.waitUntil(self.registration.showNotification(a.title || "Boogie's Ops", options));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var link = (e.notification.data && e.notification.data.link) || '/alerts';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    if (!list.length) return self.clients.openWindow(link);
    return list[0].focus().then(function (c) { (c || list[0]).postMessage({ openLink: link }); });
  }));
});
