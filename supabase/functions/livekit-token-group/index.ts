import { createClient } from "npm:@supabase/supabase-js@2";
import { AccessToken } from "npm:livekit-server-sdk@2";

const cors = { "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "unauthorized" }, 401);

    const { call_id } = await req.json();
    const { data: call } = await sb.from("sakhi_group_calls")
      .select("id,status,call_type").eq("id", call_id).single();
    if (!call || call.status !== "active") return json({ error: "call not active" }, 409);

    const { data: mem } = await sb.from("sakhi_group_call_members")
      .select("name,status").eq("call_id", call_id).eq("user_id", user.id).single();
    if (!mem || !["invited", "joined"].includes(mem.status)) return json({ error: "forbidden" }, 403);

    const key = Deno.env.get("LIVEKIT_API_KEY"), secret = Deno.env.get("LIVEKIT_API_SECRET"), url = Deno.env.get("LIVEKIT_URL");
    if (!key || !secret || !url) return json({ error: "server not configured" }, 500);

    const at = new AccessToken(key, secret, { identity: user.id, name: mem.name ?? "Sakhi", ttl: "3h" });
    at.addGrant({ room: `g-${call.id}`, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });
    return json({ token: await at.toJwt(), url, room: `g-${call.id}` });
  } catch (e) { return json({ error: String(e) }, 500); }
});
