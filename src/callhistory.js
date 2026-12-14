// কল হিস্ট্রি — আগের calls টেবিল + গ্রুপ কল মিলিয়ে (Messenger ধাপ-১)
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const bn = (n) => String(n).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);

export async function loadCallHistory(sb, meId, convs = [], limit = 50) {
  const convIds = convs.map((c) => c.id);
  const nameByConv = Object.fromEntries(convs.map((c) => [c.id, c]));
  const [one, grp] = await Promise.all([
    convIds.length
      ? sb.from("calls").select("*").in("conversation_id", convIds).order("created_at", { ascending: false }).limit(limit)
      : Promise.resolve({ data: [] }),
    sb.from("sakhi_group_call_members")
      .select("status,joined_at,call:sakhi_group_calls(id,title,call_type,host_id,host_name,created_at,ended_at)")
      .eq("user_id", meId).order("invited_at", { ascending: false }).limit(limit),
  ]);
  const items = [];
  for (const r of one.data || []) {
    const out = r.caller_id === meId;
    const conv = nameByConv[r.conversation_id] || {};
    const dur = r.answered_at && r.ended_at ? Math.round((new Date(r.ended_at) - new Date(r.answered_at)) / 1000) : 0;
    items.push({ key: "c" + r.id, kind: "one", type: r.kind, out, status: r.status, at: r.created_at, dur,
      convId: r.conversation_id, peerId: conv.otherId, name: conv.name || "অজানা" });
  }
  for (const m of grp.data || []) {
    const c = m.call; if (!c) continue;
    const dur = m.joined_at && c.ended_at ? Math.round((new Date(c.ended_at) - new Date(m.joined_at)) / 1000) : 0;
    items.push({ key: "g" + c.id, kind: "group", type: c.call_type, out: c.host_id === meId, status: m.status, at: c.created_at, dur,
      name: c.title || `${c.host_name || "গ্রুপ"} — গ্রুপ কল`, callId: c.id });
  }
  return items.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, limit);
}

function label(i) {
  const t = i.type === "video" ? "ভিডিও" : "অডিও", g = i.kind === "group" ? "গ্রুপ " : "";
  const d = i.dur ? ` · ${bn(Math.floor(i.dur / 60))} মি ${bn(i.dur % 60)} সে` : "";
  switch (i.status) {
    case "missed": return i.out ? `${g}${t} কল · ধরেননি` : `মিসড ${g}${t} কল`;
    case "declined": return i.out ? `${g}${t} কল · প্রত্যাখ্যান` : `${g}${t} কল · আপনি কেটেছেন`;
    case "busy": return i.out ? `${g}${t} কল · ব্যস্ত` : `মিসড ${g}${t} কল`;
    case "ended": case "left": case "joined": case "accepted": return `${i.out ? "আউটগোয়িং" : "ইনকামিং"} ${g}${t} কল${d}`;
    default: return `${g}${t} কল`;
  }
}
export function renderCallHistory(el, items, { onCallBack } = {}) {
  if (!items.length) { el.innerHTML = `<div style="padding:24px;text-align:center;opacity:.7">এখনো কোনো কল নেই।</div>`; return; }
  el.innerHTML = items.map((i) => {
    const red = !i.out && ["missed", "busy"].includes(i.status);
    const when = new Date(i.at).toLocaleString("bn-BD", { dateStyle: "medium", timeStyle: "short" });
    return `<div style="display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid #8884">
      <div style="width:44px;height:44px;border-radius:50%;background:#8a2575;color:#fff;display:flex;align-items:center;justify-content:center">${esc((i.name || "স").charAt(0))}</div>
      <div style="flex:1;min-width:0"><div style="font-weight:600">${esc(i.name)}</div>
        <div style="font-size:13px;color:${red ? "#e53935" : "inherit"};opacity:${red ? 1 : .75}">${esc(label(i))}</div>
        <div style="font-size:12px;opacity:.6">${esc(when)}</div></div>
      ${i.kind === "one" ? `<button data-k="${i.key}" style="border:0;background:none;font-size:22px">${i.type === "video" ? "🎥" : "📞"}</button>` : ""}</div>`;
  }).join("");
  el.querySelectorAll("button[data-k]").forEach((b) => b.onclick = () => { const it = items.find((x) => x.key === b.dataset.k); if (it) onCallBack?.(it); });
}
