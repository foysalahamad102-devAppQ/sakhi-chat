// ক্লায়েন্ট-সাইড Web Push: service worker নিবন্ধন, সাবস্ক্রাইব/আনসাবস্ক্রাইব।
const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY;

export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!VAPID;

// iPhone-এ পুশ শুধু হোম স্ক্রিনে যোগ করা অ্যাপে চলে
function isIOSBrowserTab() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
  return ios && !standalone;
}

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try { await navigator.serviceWorker.register('/sw.js'); } catch { /* ignore */ }
}

function b64ToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function currentSub() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function pushEnabled() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  return !!(await currentSub());
}

export async function enablePush(sb) {
  if (!pushSupported()) throw new Error('এই ব্রাউজারে পুশ নোটিফিকেশন সমর্থিত নয় (অথবা VAPID কী সেট করা নেই)।');
  if (isIOSBrowserTab()) throw new Error('iPhone-এ আগে অ্যাপটি "Add to Home Screen" করে হোম স্ক্রিন থেকে খুলুন।');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('নোটিফিকেশনের অনুমতি দেওয়া হয়নি।');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) }));
  const j = sub.toJSON();
  const { error } = await sb.rpc('register_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}

// লগআউট বা বন্ধ করার সময়: এই ডিভাইসে আর পুশ যাবে না
export async function removePush(sb) {
  try {
    if (!('serviceWorker' in navigator)) return;
    const sub = await currentSub();
    if (!sub) return;
    await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  } catch { /* ignore */ }
}
