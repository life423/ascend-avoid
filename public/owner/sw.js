'use strict';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch { /* Never trust a notification payload to be valid JSON. */ }
  const test = payload.type === 'test';
  const roomId = typeof payload.roomId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(payload.roomId) ? payload.roomId : '';
  const name = typeof payload.name === 'string' ? payload.name.slice(0, 80) : typeof payload.playerName === 'string' ? payload.playerName.slice(0, 80) : 'A player';
  const count = Number.isSafeInteger(payload.count) && payload.count > 0 ? payload.count : Number.isSafeInteger(payload.online) && payload.online > 0 ? payload.online : null;
  const body = test ? 'Owner alerts are working on this device.' : `${name} joined the public arena.${count ? ` ${count} ${count === 1 ? 'player is' : 'players are'} online.` : ''} Tap to join them.`;
  event.waitUntil(self.registration.showNotification(test ? 'Ascend Avoid test alert' : 'A player joined Ascend Avoid', {
    body,
    icon: '/icons/app-192.png?v=v12',
    badge: '/favicon-48x48.png',
    tag: test ? 'ascend-owner-test' : 'ascend-owner-' + (roomId || 'arena'),
    renotify: true,
    data: { test, roomId },
    actions: [{ action: 'join', title: test ? 'Open player watch' : 'Join their arena' }],
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  const roomId = typeof data.roomId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(data.roomId) ? data.roomId : '';
  const target = new URL(data.test || !roomId ? '/owner/' : '/', self.location.origin);
  if (roomId && !data.test) target.searchParams.set('room', roomId);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => client.url === target.href);
    if (existing) return existing.focus();
    return self.clients.openWindow(target.href);
  })());
});
