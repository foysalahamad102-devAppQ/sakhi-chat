// Edge Function: কল শুরু হলে অন্য সদস্যদের Android ডিভাইসে FCM high-priority push।
// আগের calls টেবিল ব্যবহার করে। Secret: FCM_SERVICE_ACCOUNT (Firebase service account JSON)।
import { createClient } from 'npm:@supabase/supabase-js@2';
import { SignJWT, importPKCS8 } from 'npm:jose@5';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

async function fcmAccessToken(sa: any): Promise<string> {
  const key = await importPKCS8(sa.private_key, 'RS256');
  const jwt = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email).setSubject(sa.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt().setExpirationTime('1h').sign(key);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('fcm auth failed');
  return j.access_token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const userSb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userSb.auth.getUser();
    if (!user) return json({ error: 'unauthorized' }, 401);

    const { call_id } = await req.json();
    const { data: call } = await userSb.from('calls').select('*').eq('id', call_id).maybeSingle();
    if (!call || call.caller_id !== user.id) return json({ error: 'forbidden' }, 403);
    if (call.status !== 'ringing') return json({ skipped: call.status });

    const saRaw = Deno.env.get('FCM_SERVICE_ACCOUNT');
    if (!saRaw) return json({ error: 'server not configured' }, 500);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: members } = await admin.from('conversation_members').select('user_id')
      .eq('conversation_id', call.conversation_id).neq('user_id', user.id);
    let ids = (members ?? []).map((m) => m.user_id as string);
    const { data: blocked } = await admin.from('blocks').select('blocker_id')
      .eq('blocked_id', user.id).in('blocker_id', ids);
    const blockers = new Set((blocked ?? []).map((b) => b.blocker_id as string));
    ids = ids.filter((i) => !blockers.has(i));
    if (!ids.length) return json({ sent: 0 });

    const { data: toks } = await admin.from('sakhi_device_tokens').select('token').in('user_id', ids);
    if (!toks?.length) return json({ sent: 0 });

    const { data: prof } = await admin.from('profiles').select('display_name,username').eq('id', user.id).maybeSingle();
    const callerName = prof?.display_name || prof?.username || 'সখী';
    const sa = JSON.parse(saRaw);
    const access = await fcmAccessToken(sa);
    const isVideo = call.kind === 'video';
    let sent = 0;

    for (const { token } of toks) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: callerName, body: isVideo ? 'ভিডিও কল আসছে…' : 'অডিও কল আসছে…' },
            data: { type: 'incoming_call', call_id: call.id, call_type: call.kind, caller_id: user.id },
            android: {
              priority: 'HIGH', ttl: '30s',
              notification: {
                channel_id: 'calls', sound: 'default', default_vibrate_timings: true,
                notification_priority: 'PRIORITY_MAX', visibility: 'PUBLIC', tag: call.id,
              },
            },
          },
        }),
      });
      if (res.ok) sent++;
      else if (res.status === 404 || res.status === 400) {
        await admin.from('sakhi_device_tokens').delete().eq('token', token);
      }
    }
    return json({ sent });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
