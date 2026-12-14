const RING_MS = 45000;
let ctx = null;
let channel = null;
let overlay = null;
let active = null; // { call, name, room, joining, role }
let incoming = null; // call row
let ringTimer = null;
let tick = null;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kindLabel = (k) => (k === 'video' ? 'ভিডিও কল' : 'অডিও কল');

function ensureOverlay() {
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.id = 'call-overlay';
  overlay.hidden = true;
  document.body.appendChild(overlay);
}

function hide() {
  overlay.hidden = true;
  overlay.innerHTML = '';
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function showCard(title, sub, buttons) {
  overlay.hidden = false;
  overlay.innerHTML = `<div class="call-card">
    <div class="avatar big">${esc((title || '?').trim().charAt(0).toUpperCase())}</div>
    <h2>${esc(title)}</h2><p>${esc(sub)}</p><div class="call-actions"></div></div>`;
  const box = overlay.querySelector('.call-actions');
  buttons.forEach((b) => {
    const el = document.createElement('button');
    el.className = 'callbtn ' + b.cls;
    el.textContent = b.label;
    el.onclick = b.fn;
    box.appendChild(el);
  });
}

// ---------- public API ----------
export function initCalls(c) {
  stopCalls();
  ctx = c;
  ensureOverlay();
  channel = ctx.sb
    .channel('calls-' + ctx.getMe().id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls' }, (p) => onInsert(p.new))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls' }, (p) => onUpdate(p.new))
    .subscribe();
  setTimeout(checkPending, 800); // নোটিফিকেশন থেকে অ্যাপ খুললে চলমান রিং ধরার জন্য
}

async function checkPending() {
  if (!ctx) return;
  const since = new Date(Date.now() - RING_MS).toISOString();
  const { data } = await ctx.sb.from('calls').select('*').eq('status', 'ringing')
    .neq('caller_id', ctx.getMe().id).gte('created_at', since)
    .order('created_at', { ascending: false }).limit(1);
  if (data?.[0]) onInsert(data[0]);
}

export function stopCalls() {
  if (channel && ctx) ctx.sb.removeChannel(channel);
  channel = null;
  if (active || incoming) cleanup();
}

export async function startCall(conversationId, kind, name) {
  if (active || incoming) return toast('আরেকটি কল চলছে।');
  const { data: call, error } = await ctx.sb.from('calls').insert({ conversation_id: conversationId, kind }).select().single();
  if (error) return toast('কল শুরু করা যায়নি: ' + error.message);
  active = { call, name, room: null, joining: false, role: 'caller' };
  showCard(name, kindLabel(kind) + ' করা হচ্ছে…', [{ label: 'বাতিল', cls: 'end', fn: () => endCall('missed') }]);
  ringTimer = setTimeout(() => {
    if (active && active.call.id === call.id && !active.joining) {
      endCall('missed');
      toast('কেউ ধরেনি।');
    }
  }, RING_MS);
}

// ---------- realtime events ----------
async function onInsert(c) {
  if (c.caller_id === ctx.getMe().id || c.status !== 'ringing') return;
  if (incoming?.id === c.id || active?.call.id === c.id) return; // একই কল দুইবার নয়
  if (Date.now() - new Date(c.created_at).getTime() > RING_MS) return;
  if (active || incoming) {
    await ctx.sb.from('calls').update({ status: 'declined' }).eq('id', c.id);
    return;
  }
  let conv = ctx.getConvs().find((x) => x.id === c.conversation_id);
  if (!conv) {
    await ctx.reloadConvs();
    conv = ctx.getConvs().find((x) => x.id === c.conversation_id);
  }
  const name = conv?.name || 'কেউ একজন';
  incoming = c;
  showCard(name, kindLabel(c.kind) + ' আসছে…', [
    { label: 'ধরুন', cls: 'accept', fn: () => acceptIncoming(name) },
    { label: 'কাটুন', cls: 'end', fn: declineIncoming },
  ]);
  setTimeout(() => {
    if (incoming && incoming.id === c.id) { incoming = null; hide(); }
  }, RING_MS);
}

function onUpdate(c) {
  if (active && active.call.id === c.id) {
    active.call = c;
    if (c.status === 'accepted' && !active.joining && active.role === 'caller') {
      clearTimeout(ringTimer);
      joinRoom();
    } else if (c.status === 'declined') {
      cleanup('কল কেটে দেওয়া হয়েছে।');
    } else if (c.status === 'ended' || c.status === 'missed') {
      cleanup('কল শেষ হয়েছে।');
    }
    return;
  }
  if (incoming && incoming.id === c.id && c.status !== 'ringing') {
    incoming = null;
    hide();
    if (c.status === 'missed') toast('মিসড কল।');
  }
}

// ---------- actions ----------
async function acceptIncoming(name) {
  const c = incoming;
  if (!c) return;
  incoming = null;
  active = { call: { ...c, status: 'accepted' }, name, room: null, joining: false, role: 'callee' };
  const { error } = await ctx.sb.from('calls').update({ status: 'accepted' }).eq('id', c.id);
  if (error) return cleanup('কল ধরা যায়নি।');
  joinRoom();
}

async function declineIncoming() {
  const c = incoming;
  incoming = null;
  hide();
  if (c) await ctx.sb.from('calls').update({ status: 'declined' }).eq('id', c.id);
}

async function endCall(status = 'ended') {
  if (!active) return;
  const id = active.call.id;
  cleanup();
  await ctx.sb.from('calls').update({ status, ended_at: new Date().toISOString() }).eq('id', id);
}

// ---------- LiveKit room ----------
async function joinRoom() {
  active.joining = true;
  const { Room, RoomEvent } = await import('livekit-client'); // শুধু কলের সময় লোড হবে
  const isVideo = active.call.kind === 'video';
  const { data, error } = await ctx.sb.functions.invoke('livekit-token', { body: { call_id: active.call.id } });
  if (error || !data?.token) return failJoin('কলে সংযোগ করা যায়নি (টোকেন)।');

  overlay.hidden = false;
  overlay.innerHTML = `<div class="incall">
    <div class="remote" id="remote"></div>
    <video class="local" id="local" muted playsinline autoplay ${isVideo ? '' : 'hidden'}></video>
    <div class="who"><b>${esc(active.name)}</b><span id="timer">সংযোগ হচ্ছে…</span></div>
    <button class="callbtn accept" id="enable-audio" hidden>🔊 শব্দ চালু করুন</button>
    <div class="call-actions bar">
      <button class="callbtn round" id="mute">🎤</button>
      ${isVideo ? '<button class="callbtn round" id="cam">📹</button>' : ''}
      <button class="callbtn end round" id="hang">✕</button>
    </div></div>`;
  const remote = overlay.querySelector('#remote');
  const local = overlay.querySelector('#local');

  const room = new Room({ adaptiveStream: true, dynacast: true });
  active.room = room;

  room.on(RoomEvent.TrackSubscribed, (track) => {
    const el = track.attach();
    if (track.kind === 'video') remote.appendChild(el);
    else overlay.appendChild(el);
    startTimer();
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((e) => e.remove()));
  room.on(RoomEvent.ParticipantDisconnected, () => endCall('ended'));
  room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
    const b = overlay.querySelector('#enable-audio');
    if (b) b.hidden = room.canPlaybackAudio;
  });
  overlay.querySelector('#enable-audio').onclick = () => room.startAudio();

  overlay.querySelector('#hang').onclick = () => endCall('ended');
  const muteBtn = overlay.querySelector('#mute');
  muteBtn.onclick = async () => {
    const on = room.localParticipant.isMicrophoneEnabled;
    await room.localParticipant.setMicrophoneEnabled(!on);
    muteBtn.textContent = on ? '🔇' : '🎤';
  };
  const camBtn = overlay.querySelector('#cam');
  if (camBtn) {
    camBtn.onclick = async () => {
      const on = room.localParticipant.isCameraEnabled;
      const pub = await room.localParticipant.setCameraEnabled(!on);
      if (!on && pub?.track) pub.track.attach(local);
      local.hidden = on;
      camBtn.textContent = on ? '🚫' : '📹';
    };
  }

  try {
    await room.connect(data.url, data.token);
    if (active?.room !== room) return room.disconnect(); // ইতিমধ্যে কেটে দেওয়া হয়েছে
    await room.localParticipant.setMicrophoneEnabled(true);
    if (isVideo) {
      const pub = await room.localParticipant.setCameraEnabled(true);
      if (pub?.track) pub.track.attach(local);
    }
  } catch (e) {
    failJoin('মাইক/ক্যামেরার অনুমতি দিন অথবা ইন্টারনেট চেক করুন।');
  }
}

function startTimer() {
  if (tick) return;
  const t0 = Date.now();
  tick = setInterval(() => {
    const el = overlay.querySelector('#timer');
    if (!el) return;
    const s = Math.floor((Date.now() - t0) / 1000);
    el.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }, 1000);
}

async function failJoin(msg) {
  const id = active?.call.id;
  cleanup(msg);
  if (id) await ctx.sb.from('calls').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', id);
}

function cleanup(msg) {
  clearTimeout(ringTimer);
  clearInterval(tick);
  tick = null;
  try { active?.room?.disconnect(); } catch { /* ignore */ }
  active = null;
  incoming = null;
  if (overlay) hide();
  if (msg) toast(msg);
}
