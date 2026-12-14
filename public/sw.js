// Service worker: ব্যাকগ্রাউন্ডে পুশ নোটিফিকেশন দেখায়।
// গোপনীয়তার জন্য নোটিফিকেশনে নাম বা মেসেজের লেখা দেখানো হয় না।

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { /* ignore */ }

  event.waitUntil((async () => {
    // অ্যাপ সামনে খোলা থাকলে অ্যাপ নিজেই রিয়েলটাইমে দেখায়, নোটিফিকেশন লাগে না
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some((w) => w.visibilityState === 'visible')) return;

    const isCall = d.type === 'call';
    const title = isCall ? (d.kind === 'video' ? 'ভিডিও কল আসছে' : 'অডিও কল আসছে') : 'নতুন মেসেজ';
    await self.registration.showNotification(title, {
      body: 'খুলতে ট্যাপ করুন',
      tag: isCall ? 'call-' + d.call_id : 'msg-' + d.conversation_id,
      renotify: true,
      requireInteraction: isCall,
      vibrate: isCall ? [300, 150, 300, 150, 300] : [120],
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { conv: d.conversation_id, call: d.call_id || null },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const conv = event.notification.data?.conv;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.length) {
      const w = wins[0];
      await w.focus();
      w.postMessage({ conv });
    } else {
      await self.clients.openWindow(conv ? '/?c=' + encodeURIComponent(conv) : '/');
    }
  })());
});
