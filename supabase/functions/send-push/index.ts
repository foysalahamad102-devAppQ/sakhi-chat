// Supabase Edge Function: নতুন মেসেজ বা কল এলে অন্য সদস্যদের ডিভাইসে পুশ পাঠায়।
// ডাটাবেস ট্রিগার (push.sql) এটাকে ডাকে। ডেপ্লয় করতে হবে --no-verify-jwt দিয়ে;
// সুরক্ষা দেয় x-webhook-secret হেডার।
//
// গোপনীয়তা: পুশের পেলোডে শুধু ধরন ও আইডি যায়। নাম বা মেসেজের লেখা যায় না।
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT')!, // যেমন mailto:you@example.com
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

const ok = () => new Response('ok');

Deno.serve(async (req) => {
  if (req.headers.get('x-webhook-secret') !== Deno.env.get('WEBHOOK_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }
  try {
    const p = await req.json();
    if (p.type !== 'INSERT') return ok();
    const r = p.record;

    let senderId: string;
    let payload: Record<string, unknown>;
    let ttl: number;
    let urgency: 'high' | 'normal';

    if (p.table === 'messages') {
      senderId = r.sender_id;
      payload = { type: 'message', conversation_id: r.conversation_id };
      ttl = 86400;
      urgency = 'normal';
    } else if (p.table === 'calls') {
      if (r.status !== 'ringing') return ok();
      senderId = r.caller_id;
      payload = { type: 'call', kind: r.kind, call_id: r.id, conversation_id: r.conversation_id };
      ttl = 45; // রিং করার সময় পেরোলে পুশ অর্থহীন
      urgency = 'high';
    } else {
      return ok();
    }

    const { data: members } = await admin
      .from('conversation_members').select('user_id')
      .eq('conversation_id', r.conversation_id).neq('user_id', senderId);
    let ids = (members ?? []).map((m) => m.user_id as string);
    if (!ids.length) return ok();

    // যে ব্লক করেছে তাকে পুশ পাঠানো হবে না
    const { data: blocked } = await admin
      .from('blocks').select('blocker_id').eq('blocked_id', senderId).in('blocker_id', ids);
    const blockers = new Set((blocked ?? []).map((b) => b.blocker_id as string));
    ids = ids.filter((i) => !blockers.has(i));
    if (!ids.length) return ok();

    const { data: subs } = await admin.from('push_subscriptions').select('*').in('user_id', ids);
    await Promise.all((subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: ttl, urgency },
        );
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);
      }
    }));
    return ok();
  } catch (_e) {
    return new Response('error', { status: 500 }); // বিষয়বস্তু লগ করা হয় না
  }
});
