// livekit-client শুধু কলের সময় লোড হবে (আগের calls.js-এর মতোই, বান্ডল হালকা রাখতে)
let Room, RoomEvent, Track, ConnectionQuality, VideoPresets, VideoQuality, DisconnectReason;

const RING_MS = 30000, MAX_GROUP = 8;
let sb = null, me = null, g = null, chan = null, opts = {};
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function ensureUI() {
  if ($("sakhi-gcall-root")) return $("sakhi-gcall-root");
  const st = document.createElement("style"); st.id = "sakhi-gcall-style";
  st.textContent = `
  #sakhi-gcall-root{position:fixed;inset:0;z-index:99998;background:#1b0f1a;color:#fff;font-family:system-ui,sans-serif;
    display:flex;flex-direction:column;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
  #sakhi-gcall-root[hidden]{display:none}
  .sg-head{padding:12px 16px;font-size:18px;font-weight:600;display:flex;justify-content:space-between}
  .sg-grid{flex:1;display:grid;gap:6px;padding:6px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));
    grid-auto-rows:minmax(120px,1fr);overflow:auto}
  .sg-tile{position:relative;background:#2a1a28;border-radius:12px;overflow:hidden;display:flex;align-items:center;justify-content:center;
    border:2px solid transparent}
  .sg-tile.speaking{border-color:#4caf50}
  .sg-tile video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .sg-tile .sg-av{font-size:40px;width:76px;height:76px;border-radius:50%;background:#8a2575;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .sg-tile .sg-av img{width:100%;height:100%;object-fit:cover}
  .sg-name{position:absolute;left:8px;bottom:6px;background:#0008;padding:2px 8px;border-radius:8px;font-size:13px;z-index:2}
  .sg-bar{display:flex;gap:12px;justify-content:center;padding:14px 8px 22px;flex-wrap:wrap}
  .sg-btn{width:58px;height:58px;border-radius:50%;border:0;font-size:22px;background:rgba(255,255,255,.18);color:#fff}
  .sg-btn.off{background:#fff;color:#222}.sg-btn.red{background:#e53935}.sg-btn.green{background:#2e7d32}
  .sg-center{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:24px}
  #sg-banner{text-align:center;background:#000a;margin:0 12px;padding:6px;border-radius:10px;font-size:14px}
  #sg-banner:empty{display:none}
  .sg-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#000c;color:#fff;padding:10px 16px;border-radius:12px;z-index:100001;max-width:86%;text-align:center}`;
  document.head.appendChild(st);
  const r = document.createElement("div"); r.id = "sakhi-gcall-root"; r.hidden = true; document.body.appendChild(r); return r;
}
const show = (h) => { const r = ensureUI(); r.innerHTML = h; r.hidden = false; };
const hide = () => { const r = $("sakhi-gcall-root"); if (r) { r.hidden = true; r.innerHTML = ""; } };
const toast = (m, ms = 3500) => { const t = document.createElement("div"); t.className = "sg-toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), ms); };
const oneToOneBusy = () => { const r = $("call-overlay"); return !!(r && !r.hidden && r.innerHTML); };

async function ensureMedia(type) {
  try { const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === "video" }); s.getTracks().forEach((t) => t.stop()); return true; }
  catch (e) {
    const what = type === "video" ? "মাইক্রোফোন ও ক্যামেরা" : "মাইক্রোফোন";
    if (e?.name === "NotAllowedError") toast(`${what}-এর অনুমতি দেওয়া নেই। ফোনের সেটিংস → অ্যাপ → সখী চ্যাট → অনুমতি থেকে চালু করুন।`, 6000);
    else if (e?.name === "NotFoundError") toast("ফোনে মাইক বা ক্যামেরা পাওয়া যায়নি।");
    else toast("মাইক/ক্যামেরা চালু করা যায়নি।");
    return false;
  }
}

/* ---------- শুরু ---------- */
export function initGroupCalls(supabase, user, options = {}) {
  if (chan && me?.id === user.id) return;
  if (chan) { try { sb.removeChannel(chan); } catch {} }
  sb = supabase; me = user; opts = options; ensureUI();
  chan = sb.channel(`sakhi-gcall-${me.id}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "sakhi_group_call_members", filter: `user_id=eq.${me.id}` },
        (p) => onInvite(p.new)).subscribe();
}
export function destroyGroupCalls() { if (chan) { try { sb.removeChannel(chan); } catch {} chan = null; } if (g) leave(); }

/* ---------- গ্রুপ কল শুরু (হোস্ট) ---------- */
// people: [{id,name,avatar}] — নিজেকে বাদ দিয়ে
export async function startGroupCall(people, type = "audio", title = "") {
  if (!sb || !me) return toast("আগে লগইন করুন।");
  if (g || oneToOneBusy()) return toast("আপনি আগে থেকেই একটি কলে আছেন।");
  const others = (people || []).filter((p) => p.id !== me.id);
  if (others.length < 1) return toast("কমপক্ষে একজনকে বেছে নিন।");
  if (others.length + 1 > MAX_GROUP) return toast(`গ্রুপ কলে সর্বোচ্চ ${MAX_GROUP} জন থাকতে পারবেন।`);
  if (!(await ensureMedia(type))) return;
  const { data: call, error } = await sb.from("sakhi_group_calls")
    .insert({ host_id: me.id, host_name: me.name, call_type: type, title: title || null }).select().single();
  if (error || !call) return toast("গ্রুপ কল শুরু করা যায়নি।");
  const rows = [{ call_id: call.id, user_id: me.id, name: me.name, avatar: me.avatar || null, status: "joined", joined_at: new Date().toISOString() },
    ...others.map((p) => ({ call_id: call.id, user_id: p.id, name: p.name, avatar: p.avatar || null, status: "invited" }))];
  const ins = await sb.from("sakhi_group_call_members").insert(rows);
  if (ins.error) { await sb.from("sakhi_group_calls").update({ status: "ended", ended_at: new Date().toISOString() }).eq("id", call.id); return toast("সদস্য যোগ করা যায়নি।"); }
  sb.functions.invoke("group-call-notify", { body: { call_id: call.id } }).catch(() => {});
  // ৩০ সেকেন্ড পর যারা ধরেনি তাদের জন্য আমার পক্ষে কিছু করার নেই — তারা নিজেরাই 'missed' করে নেয়
  joinRoom(call);
}

/* ---------- ইনভাইট পেলে (অংশগ্রহণকারী) ---------- */
let invTimer = null;
async function onInvite(row) {
  if (row.status !== "invited") return;
  if (g || oneToOneBusy()) { await sb.from("sakhi_group_call_members").update({ status: "declined" }).match({ call_id: row.call_id, user_id: me.id, status: "invited" }); return; }
  const { data: call } = await sb.from("sakhi_group_calls").select("*").eq("id", row.call_id).single();
  if (!call || call.status !== "active") return;
  const title = call.title || `${call.host_name || "কেউ"} গ্রুপ কলে ডাকছেন`;
  show(`<div class="sg-center"><div class="sg-av" style="width:110px;height:110px;border-radius:50%;background:#8a2575;display:flex;align-items:center;justify-content:center;font-size:48px">👥</div>
    <div style="font-size:24px;font-weight:600">${esc(title)}</div>
    <div style="opacity:.8">${call.call_type === "video" ? "গ্রুপ ভিডিও কল" : "গ্রুপ অডিও কল"}</div></div>
    <div class="sg-bar"><button class="sg-btn red" id="sg-decline" style="width:72px;height:72px">📞</button>
    <button class="sg-btn green" id="sg-accept" style="width:72px;height:72px">📞</button></div>`);
  g = { call, ringing: true };
  $("sg-decline").onclick = async () => { clearTimeout(invTimer); await setMine("declined", ["invited"]); g = null; hide(); };
  $("sg-accept").onclick = async () => {
    if (!(await ensureMedia(call.call_type))) return;
    clearTimeout(invTimer);
    const ok = await setMine("joined", ["invited"], { joined_at: new Date().toISOString() });
    if (!ok) { g = null; hide(); return toast("কলটি আর চালু নেই।"); }
    joinRoom(call);
  };
  invTimer = setTimeout(async () => {                     // ৩০ সেকেন্ডে না ধরলে নিজে থেকে মিসড
    if (g?.ringing) { await setMine("missed", ["invited"]); g = null; hide(); toast("মিসড গ্রুপ কল।"); }
  }, RING_MS);
}
async function setMine(status, onlyIf, extra = {}) {
  const callId = g?.call?.id; if (!callId) return false;
  const { data, error } = await sb.from("sakhi_group_call_members").update({ status, ...extra })
    .eq("call_id", callId).eq("user_id", me.id).in("status", onlyIf).select();
  return !error && !!data?.length;
}
export async function openPendingGroupInvite(callId) {   // push চাপলে
  if (!sb || g) return;
  const { data } = await sb.from("sakhi_group_call_members").select("*").eq("call_id", callId).eq("user_id", me.id).eq("status", "invited").single();
  if (data) onInvite(data); else toast("গ্রুপ কলটি আর চালু নেই।");
}

/* ---------- LiveKit রুম ---------- */
async function fetchToken(id) {
  const { data, error } = await sb.functions.invoke("livekit-token-group", { body: { call_id: id } });
  if (error || !data?.token) throw new Error("token"); return data;
}
function makeRoom() {
  return new Room({ adaptiveStream: true, dynacast: true,
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    videoCaptureDefaults: { resolution: VideoPresets.h540.resolution, facingMode: "user" },
    publishDefaults: { simulcast: true, videoSimulcastLayers: [VideoPresets.h90, VideoPresets.h180], dtx: true, red: true } });
}
async function joinRoom(call) {
  const video = call.call_type === "video";
  g = { call, video, room: null, micOn: true, camOn: video, facing: "user", sharing: false, ended: false, tiles: new Map() };
  renderRoom(call);
  try {
    ({ Room, RoomEvent, Track, ConnectionQuality, VideoPresets, VideoQuality, DisconnectReason } = await import("livekit-client"));
    const tk = await fetchToken(call.id);
    const room = makeRoom(); g.room = room; bind(room);
    await room.connect(tk.url, tk.token);
    ensureTile(room.localParticipant, true);
    room.remoteParticipants.forEach((p) => ensureTile(p));
    await room.localParticipant.setMicrophoneEnabled(true);
    if (video) { const pub = await room.localParticipant.setCameraEnabled(true); if (pub?.track) pub.track.attach(g.tiles.get(me.id).video); }
  } catch { toast("গ্রুপ কলে সংযোগ করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।"); leave(); }
}
function renderRoom(call) {
  show(`<div class="sg-head"><span>${esc(call.title || "গ্রুপ কল")}</span><span id="sg-count">1 জন</span></div>
    <div id="sg-banner"></div><div class="sg-grid" id="sg-grid"></div>
    <div class="sg-bar"><button class="sg-btn" id="sg-mic">🎤</button>
      ${g.video ? `<button class="sg-btn" id="sg-cam">🎥</button><button class="sg-btn" id="sg-flip">🔄</button>` : ""}
      <button class="sg-btn" id="sg-scr">🖥️</button>
      <button class="sg-btn red" id="sg-end">📞</button></div>`);
  $("sg-mic").onclick = async () => { g.micOn = !g.micOn; await g.room?.localParticipant.setMicrophoneEnabled(g.micOn); sync(); };
  if ($("sg-cam")) $("sg-cam").onclick = async () => { g.camOn = !g.camOn; g.autoCamOff = false; const pub = await g.room?.localParticipant.setCameraEnabled(g.camOn);
    if (g.camOn && pub?.track) pub.track.attach(g.tiles.get(me.id).video); sync(); };
  if ($("sg-flip")) $("sg-flip").onclick = flip;
  $("sg-scr").onclick = toggleScreen;
  $("sg-end").onclick = leave;
}
function sync() {
  const set = (id, off, a, b) => { const e = $(id); if (e) { e.classList.toggle("off", off); e.textContent = off ? b : a; } };
  set("sg-mic", !g.micOn, "🎤", "🔇"); set("sg-cam", !g.camOn || g.autoCamOff, "🎥", "🚫");
  const s = $("sg-scr"); if (s) s.classList.toggle("off", g.sharing);
}
function ensureTile(p, isLocal = false) {
  if (!g || g.tiles.has(p.identity)) return;
  const el = document.createElement("div"); el.className = "sg-tile";
  const nm = p.name || (isLocal ? me.name : "সদস্য");
  el.innerHTML = `<div class="sg-av">${esc(nm.trim().charAt(0) || "স")}</div><video autoplay playsinline ${isLocal ? "muted" : ""} style="display:none${isLocal ? ";transform:scaleX(-1)" : ""}"></video><div class="sg-name">${esc(isLocal ? "আপনি" : nm)}</div>`;
  $("sg-grid")?.appendChild(el);
  g.tiles.set(p.identity, { el, video: el.querySelector("video") });
  const c = $("sg-count"); if (c) c.textContent = `${g.tiles.size} জন`;
}
function dropTile(id) { const t = g?.tiles.get(id); if (t) { t.el.remove(); g.tiles.delete(id); const c = $("sg-count"); if (c) c.textContent = `${g.tiles.size} জন`; } }
function bind(room) {
  room
    .on(RoomEvent.ParticipantConnected, (p) => ensureTile(p))
    .on(RoomEvent.ParticipantDisconnected, (p) => dropTile(p.identity))
    .on(RoomEvent.TrackSubscribed, (track, pub, p) => {
      ensureTile(p); const t = g.tiles.get(p.identity);
      if (track.kind === Track.Kind.Video) { track.attach(t.video); t.video.style.display = "block"; }
      else { const a = track.attach(); a.style.display = "none"; ensureUI().appendChild(a); a.play?.().catch(() => {}); }
    })
    .on(RoomEvent.TrackUnsubscribed, (track, pub, p) => {
      if (track.kind === Track.Kind.Video) { track.detach(); const t = g?.tiles.get(p.identity); if (t) t.video.style.display = "none"; }
      else track.detach().forEach((e) => e.remove());
    })
    .on(RoomEvent.TrackMuted, (pub, p) => { if (pub.kind === "video" && !p.isLocal) { const t = g?.tiles.get(p.identity); if (t) t.video.style.display = "none"; } })
    .on(RoomEvent.TrackUnmuted, (pub, p) => { if (pub.kind === "video" && !p.isLocal) { const t = g?.tiles.get(p.identity); if (t) t.video.style.display = "block"; } })
    .on(RoomEvent.ActiveSpeakersChanged, (sp) => { const ids = new Set(sp.map((s) => s.identity)); g?.tiles.forEach((t, id) => t.el.classList.toggle("speaking", ids.has(id))); })
    .on(RoomEvent.ConnectionQualityChanged, (q, p) => { if (p.isLocal) adapt(q); })
    .on(RoomEvent.Reconnecting, () => banner("নেট দুর্বল — আবার সংযোগ হচ্ছে…"))
    .on(RoomEvent.Reconnected, () => banner(""))
    .on(RoomEvent.Disconnected, (reason) => { if (g && !g.ended && reason !== DisconnectReason.CLIENT_INITIATED) rejoin(g); });
}
const banner = (t) => { const e = $("sg-banner"); if (e) e.textContent = t || ""; };
async function rejoin(c) {
  for (let i = 1; i <= 5 && g === c && !c.ended; i++) {
    banner(`সংযোগ ছিন্ন — আবার চেষ্টা (${i}/5)…`); await new Promise((r) => setTimeout(r, 1500 * i));
    try {
      const tk = await fetchToken(c.call.id); const room = makeRoom(); bind(room); await room.connect(tk.url, tk.token);
      try { c.room.removeAllListeners(); c.room.disconnect(); } catch {} c.room = room;
      room.remoteParticipants.forEach((p) => ensureTile(p));
      await room.localParticipant.setMicrophoneEnabled(c.micOn);
      if (c.video && c.camOn) { const pub = await room.localParticipant.setCameraEnabled(true); if (pub?.track) pub.track.attach(c.tiles.get(me.id).video); }
      banner(""); return;
    } catch {}
  }
  if (g === c && !c.ended) { toast("সংযোগ ফিরিয়ে আনা যায়নি।"); leave(); }
}
function adapt(q) {                                         // নেট দুর্বল হলে ভিডিও কমাও, অডিও ঠিক রাখো
  if (!g?.room) return;
  const poor = q === ConnectionQuality.Poor || q === ConnectionQuality.Lost;
  g.room.remoteParticipants.forEach((p) => p.videoTrackPublications.forEach((pub) => { try { pub.setVideoQuality(poor ? VideoQuality.LOW : VideoQuality.MEDIUM); } catch {} }));
  if (!g.video) return;
  if (q === ConnectionQuality.Lost && g.camOn && !g.autoCamOff) { g.autoCamOff = true; g.room.localParticipant.setCameraEnabled(false); banner("নেট খুব দুর্বল — ভিডিও সাময়িক বন্ধ, অডিও চালু আছে।"); sync(); }
  else if ((q === ConnectionQuality.Good || q === ConnectionQuality.Excellent) && g.autoCamOff) { g.autoCamOff = false; if (g.camOn) g.room.localParticipant.setCameraEnabled(true).then((pub) => { if (pub?.track) pub.track.attach(g.tiles.get(me.id).video); }); banner(""); sync(); }
  else if (poor) banner("নেট দুর্বল — ভিডিওর মান কমানো হয়েছে।");
}
async function flip() {
  if (!g?.room || !g.camOn) return;
  const t = g.room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack; if (!t) return;
  g.facing = g.facing === "user" ? "environment" : "user";
  try { await t.restartTrack({ facingMode: g.facing }); const v = g.tiles.get(me.id)?.video; if (v) v.style.transform = g.facing === "user" ? "scaleX(-1)" : "none"; }
  catch { g.facing = g.facing === "user" ? "environment" : "user"; toast("ক্যামেরা বদলানো যায়নি।"); }
}
async function toggleScreen() {
  if (!g?.room) return;
  if (!navigator.mediaDevices?.getDisplayMedia) return toast("এই ফোনে স্ক্রিন শেয়ার এখনো চালু নেই (ওয়েব/ডেস্কটপে চলবে)।", 5000);
  try { g.sharing = !g.sharing; await g.room.localParticipant.setScreenShareEnabled(g.sharing, { audio: false }); }
  catch { g.sharing = false; toast("স্ক্রিন শেয়ার চালু করা যায়নি।"); } sync();
}
export async function leave() {
  const c = g; if (!c || c.ended) { hide(); g = null; return; } c.ended = true;
  clearTimeout(invTimer);
  try { c.room?.removeAllListeners(); c.room?.disconnect(); } catch {}
  document.querySelectorAll("#sakhi-gcall-root audio").forEach((a) => a.remove());
  try { await sb.rpc("leave_group_call", { cid: c.call.id }); } catch {}
  g = null; hide();
}
window.SakhiGroupCall = { init: initGroupCalls, start: startGroupCall, openInvite: openPendingGroupInvite, leave, destroy: destroyGroupCalls };
