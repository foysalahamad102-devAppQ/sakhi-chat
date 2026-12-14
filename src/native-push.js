// Android native push (FCM) — ওয়েব push (push.js) আগের মতোই থাকল, এটা শুধু native অ্যাপে।
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';

let doneFor = null;
let lastToken = null;

export async function initNativePush(sb, userId, onOpenCall) {
  if (!Capacitor.isNativePlatform() || doneFor === userId) return;
  doneFor = userId;
  try {
    await PushNotifications.createChannel({
      id: 'calls', name: 'কল', description: 'ইনকামিং অডিও/ভিডিও কল',
      importance: 5, visibility: 1, vibration: true,
    });
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive !== 'granted') perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') return;
    await PushNotifications.addListener('registration', async ({ value }) => {
      lastToken = value;
      await sb.from('sakhi_device_tokens')
        .upsert({ token: value, user_id: userId, platform: 'android', updated_at: new Date().toISOString() });
    });
    await PushNotifications.addListener('pushNotificationReceived', (n) => {
      if (n.data?.type === 'incoming_call') onOpenCall?.(n.data.call_id);
      if (n.data?.type === 'incoming_group_call') window.SakhiGroupCall?.openInvite(n.data.call_id);
    });
    await PushNotifications.addListener('pushNotificationActionPerformed', (a) => {
      const d = a.notification?.data;
      if (d?.type === 'incoming_call') onOpenCall?.(d.call_id);
      if (d?.type === 'incoming_group_call') window.SakhiGroupCall?.openInvite(d.call_id);
    });
    await PushNotifications.register();
  } catch (e) { console.warn('native push init failed', e); }
}

export async function removeNativePush(sb) {
  try {
    if (lastToken) await sb.from('sakhi_device_tokens').delete().eq('token', lastToken);
  } catch { /* ignore */ }
  doneFor = null;
}
