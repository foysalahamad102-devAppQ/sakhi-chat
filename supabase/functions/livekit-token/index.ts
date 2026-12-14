// Supabase Edge Function: কলের জন্য LiveKit টোকেন তৈরি করে।
// শুধু ওই চ্যাটের সদস্যরাই (RLS দিয়ে যাচাই) কলের রুমে ঢোকার টোকেন পায়।
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { AccessToken } from 'npm:livekit-server-sdk@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: 'unauthorized' }, 401);

    const { call_id } = await req.json();
    // RLS: সদস্য না হলে সারি পাওয়া যাবে না
    const { data: call } = await sb.from('calls').select('id,status').eq('id', call_id).maybeSingle();
    if (!call) return json({ error: 'forbidden' }, 403);
    if (!['ringing', 'accepted'].includes(call.status)) return json({ error: 'call not active' }, 409);

    const lkKey = Deno.env.get('LIVEKIT_API_KEY');
    const lkSecret = Deno.env.get('LIVEKIT_API_SECRET');
    const lkUrl = Deno.env.get('LIVEKIT_URL');
    if (!lkKey || !lkSecret || !lkUrl) return json({ error: 'server not configured' }, 500);
    const at = new AccessToken(lkKey, lkSecret, {
      identity: user.id,
      ttl: '1h',
    });
    at.addGrant({ roomJoin: true, room: call.id, canPublish: true, canSubscribe: true, canPublishData: true });
    return json({ token: await at.toJwt(), url: lkUrl, room: call.id });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
