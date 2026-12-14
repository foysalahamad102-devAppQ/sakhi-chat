import { createClient } from "npm:@supabase/supabase-js@2";
import { fcmAccessToken } from "../_shared/fcm.ts";
const cors = { "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const userSb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: { user } } = await userSb.auth.getUser();
    if (!user) return json({ error: "unauthorized" }, 401);
    const { call_id } = await req.json();
    const { data: call } = await userSb.from("sakhi_group_calls").select("*").eq("id", call_id).single();
    if (!call || call.host_id !== user.id || call.status !== "active") return json({ error: "forbidden" }, 403);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: invited } = await admin.from("sakhi_group_call_members").select("user_id")
      .eq("call_id", call_id).eq("status", "invited");
    const ids = (invited ?? []).map((m) => m.user_id);
    if (!ids.length) return json({ sent: 0 });
    const { data: toks } = await admin.from("sakhi_device_tokens").select("token").in("user_id", ids);
    if (!toks?.length) return json({ sent: 0 });

    const sa = JSON.parse(Deno.env.get("FCM_SERVICE_ACCOUNT")!);
    const access = await fcmAccessToken(sa);
    let sent = 0;
    for (const { token } of toks) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST", headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { token,
          notification: { title: call.title || `${call.host_name || "সখী"} — গ্রুপ কল`,
                          body: call.call_type === "video" ? "গ্রুপ ভিডিও কল আসছে…" : "গ্রুপ অডিও কল আসছে…" },
          data: { type: "incoming_group_call", call_id: call.id, call_type: call.call_type },
          android: { priority: "HIGH", ttl: "30s", notification: { channel_id: "calls", sound: "default",
            default_vibrate_timings: true, notification_priority: "PRIORITY_MAX", visibility: "PUBLIC", tag: call.id } } } }) });
      if (res.ok) sent++;
      else if (res.status === 404 || res.status === 400) await admin.from("sakhi_device_tokens").delete().eq("token", token);
    }
    return json({ sent });
  } catch (e) { return json({ error: String(e) }, 500); }
});
