const RING_MS = 30000; // গাইড অনুযায়ী ৩০ সেকেন্ডে missed
let ctx = null;
let channel = null;
let overlay = null;
let active = null; // { call, name, room, joining, role }
let incoming = null; // call row
let ringTimer = null;
let tick = null;
let ringInt = null;
let audioCtx = null;
let facing = 'user';
let speaker = false;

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

function ringStart() {
  ringStop();
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const beep = () => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 440; g.gain.value = 0.12; o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.4);
      navigator.vibrate?.([400, 200, 400]);
    };
    beep(); ringInt = setInterval(beep, 1500);
  } catch { /* ignore */ }
}
function ringStop() { clearInterval(ringInt); ringInt = null; try { navigator.vibrate?.(0); } catch { /* ignore */ } }

async function ensureMedia(kind) {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' });
    s.getTracks().forEach((t) => t.stop());
    return true;
  } catch (e) {
    const what = kind === 'video' ? 'মাইক্রোফোন ও ক্যামেরা' : 'মাইক্রোফোন';
    if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
      ensureOverlay();
      showCard('অনুমতি দরকার', `${what}-এর অনুমতি ছাড়া কল করা যাবে না। ফোনের সেটিংস → অ্যাপ → সখী চ্যাট → অনুমতি-তে গিয়ে ${what} চালু করুন।`,
        [{ label: 'ঠিক আছে', cls: 'accept', fn: hide }]);
    } else if (e?.name === 'NotFoundError') toast('ফোনে মাইক/ক্যামেরা পাওয়া যায়নি।');
    else if (e?.name === 'NotReadableError') toast('মাইক/ক্যামেরা অন্য অ্যাপ ব্যবহার করছে। সেটি বন্ধ করে আবার চেষ্টা করুন।');
    else toast('মাইক/ক্যামেরা চালু করা যায়নি।');
    return false;
  }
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
  if (!(await ensureMedia(kind))) return;
  // একই চ্যাটে অন্য কল চললে busy (call-fix.sql-এর পরে লগেও থাকবে)
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const { data: busyRows } = await ctx.sb.from('calls').select('id,status,created_at,caller_id')
    .eq('conversation_id', conversationId).in('status', ['ringing', 'accepted']).gt('created_at', since);
  const busy = (busyRows || []).some((r) => r.caller_id !== ctx.getMe().id &&
    (r.status === 'accepted' || Date.now() - new Date(r.created_at).getTime() < RING_MS + 3000));
  if (busy) {
    await ctx.sb.from('calls').insert({ conversation_id: conversationId, kind, status: 'busy', ended_at: new Date().toISOString() });
    return toast(`${name} এখন অন্য কলে ব্যস্ত আছেন।`);
  }
  const { data: call, error } = await ctx.sb.from('calls').insert({ conversation_id: conversationId, kind }).select().single();
  if (error) return toast('কল শুরু করা যায়নি: ' + error.message);
  active = { call, name, room: null, joining: false, role: 'caller' };
  showCard(name, kindLabel(kind) + ' করা হচ্ছে…', [{ label: 'বাতিল', cls: 'end', fn: () => endCall('missed') }]);
  ringStart();
  ctx.sb.functions.invoke('call-notify', { body: { call_id: call.id } }).catch(() => {});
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
    const { error } = await ctx.sb.from('calls').update({ status: 'busy', ended_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'ringing');
    if (error) await ctx.sb.from('calls').update({ status: 'declined' }).eq('id', c.id).eq('status', 'ringing');
    return;
  }
  let conv = ctx.getConvs().find((x) => x.id === c.conversation_id);
  if (!conv) {
    await ctx.reloadConvs();
    conv = ctx.getConvs().find((x) => x.id === c.conversation_id);
  }
  const name = conv?.name || 'কেউ একজন';
  incoming = c;
  ringStart();
  showCard(name, kindLabel(c.kind) + ' আসছে…', [
    { label: 'ধরুন', cls: 'accept', fn: () => acceptIncoming(name) },
    { label: 'কাটুন', cls: 'end', fn: declineIncoming },
  ]);
  setTimeout(async () => {
    if (incoming && incoming.id === c.id) {
      incoming = null; ringStop(); hide(); toast('মিসড কল।');
      await ctx.sb.from('calls').update({ status: 'missed', ended_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'ringing');
    }
  }, Math.max(1000, RING_MS - (Date.now() - new Date(c.created_at).getTime())));
}

function onUpdate(c) {
  if (active && active.call.id === c.id) {
    active.call = c;
    if (c.status === 'accepted' && !active.joining && active.role === 'caller') {
      clearTimeout(ringTimer);
      joinRoom();
    } else if (c.status === 'declined') {
      cleanup('কল প্রত্যাখ্যান করা হয়েছে।');
    } else if (c.status === 'busy') {
      cleanup('এখন ব্যস্ত আছেন।');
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
  if (!(await ensureMedia(c.kind))) return; // অনুমতি না দিলে incoming স্ক্রিনে ফিরে যাওয়া যায়
  incoming = null;
  ringStop();
  active = { call: { ...c, status: 'accepted' }, name, room: null, joining: false, role: 'callee' };
  let { data, error } = await ctx.sb.from('calls')
    .update({ status: 'accepted', answered_at: new Date().toISOString() })
    .eq('id', c.id).eq('status', 'ringing').select();
  if (error) { // call-fix.sql এখনো না চললে পুরোনো স্কিমায় চেষ্টা
    ({ data, error } = await ctx.sb.from('calls').update({ status: 'accepted' })
      .eq('id', c.id).eq('status', 'ringing').select());
  }
  if (error || !data?.length) return cleanup('কলটি আর চালু নেই।');
  joinRoom();
}

async function declineIncoming() {
  const c = incoming;
  incoming = null;
  ringStop();
  hide();
  if (c) await ctx.sb.from('calls').update({ status: 'declined', ended_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'ringing');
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
  ringStop();
  const { Room, RoomEvent, Track, ConnectionQuality, VideoPresets, VideoQuality, DisconnectReason } = await import('livekit-client'); // শুধু কলের সময় লোড হবে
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
      ${isVideo ? '<button class="callbtn round" id="cam">📹</button><button class="callbtn round" id="flip">🔄</button><button class="callbtn round" id="scr" title="স্ক্রিন শেয়ার">🖥️</button>' : ''}
      <button class="callbtn round" id="spk">🔊</button>
      <button class="callbtn end round" id="hang">📞</button>
    </div></div>`;
  const remote = overlay.querySelector('#remote');
  const local = overlay.querySelector('#local');

  speaker = isVideo; facing = 'user';
  const room = new Room({
    adaptiveStream: true, dynacast: true,
    audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    videoCaptureDefaults: { resolution: VideoPresets.h720.resolution, facingMode: 'user' },
    publishDefaults: { simulcast: true, videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360], dtx: true, red: true },
  });
  active.room = room;

  room.on(RoomEvent.TrackSubscribed, (track) => {
    const el = track.attach();
    if (track.kind === 'video') remote.appendChild(el);
    else overlay.appendChild(el);
    startTimer();
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((e) => e.remove()));
  let peerGone = null;
  room.on(RoomEvent.ParticipantConnected, () => { clearTimeout(peerGone); });
  room.on(RoomEvent.ParticipantDisconnected, () => {
    toast('অপর পক্ষের সংযোগ বিচ্ছিন্ন, অপেক্ষা করা হচ্ছে…');
    peerGone = setTimeout(() => { if (active?.room === room) endCall('ended'); }, 20000);
  });
  room.on(RoomEvent.Reconnecting, () => toast('নেট দুর্বল — আবার সংযোগ হচ্ছে…'));
  room.on(RoomEvent.Reconnected, () => toast('সংযোগ ফিরেছে।'));
  room.on(RoomEvent.ConnectionQualityChanged, (q, p) => {
    if (!p.isLocal) return;
    const poor = q === ConnectionQuality.Poor || q === ConnectionQuality.Lost;
    room.remoteParticipants.forEach((rp) => rp.videoTrackPublications.forEach((pub) => {
      try { pub.setVideoQuality(poor ? VideoQuality.LOW : VideoQuality.HIGH); } catch { /* ignore */ }
    }));
    if (poor) toast('নেট দুর্বল — ভিডিওর মান কমানো হয়েছে, অডিও আগে ঠিক রাখা হচ্ছে।');
  });
  room.on(RoomEvent.Disconnected, (reason) => {
    if (active?.room === room && reason !== DisconnectReason.CLIENT_INITIATED) toast('সংযোগ ছিন্ন হয়েছে।');
  });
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
  const flipBtn = overlay.querySelector('#flip');
  if (flipBtn) flipBtn.onclick = async () => {
    const t = room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
    if (!t) return;
    facing = facing === 'user' ? 'environment' : 'user';
    try {
      await t.restartTrack({ facingMode: facing, resolution: VideoPresets.h720.resolution });
      local.style.transform = facing === 'user' ? 'scaleX(-1)' : 'none';
    } catch { facing = facing === 'user' ? 'environment' : 'user'; toast('ক্যামেরা বদলানো যায়নি।'); }
  };
  const spkBtn = overlay.querySelector('#spk');
  spkBtn.onclick = async () => {
    speaker = !speaker;
    spkBtn.textContent = speaker ? '🔊' : '🔈';
    try {
      const outs = await Room.getLocalDevices('audiooutput');
      const want = speaker ? outs.find((d) => /speaker/i.test(d.label)) : outs.find((d) => /earpiece|phone|default/i.test(d.label));
      if (want) await room.switchActiveDevice('audiooutput', want.deviceId);
      else toast(speaker ? 'স্পিকার চালু' : 'স্পিকার বন্ধ');
    } catch { toast('এই ডিভাইসে স্পিকার বদলানো যায়নি।'); }
  };
  const scrBtn = overlay.querySelector('#scr');
  if (scrBtn) scrBtn.onclick = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) return toast('এই ফোনে স্ক্রিন শেয়ার এখনো চালু নেই (ওয়েব/ডেস্কটপে চলবে)।');
    try {
      const on = room.localParticipant.isScreenShareEnabled;
      await room.localParticipant.setScreenShareEnabled(!on, { audio: false });
      scrBtn.textContent = on ? '🖥️' : '⏹️';
    } catch { toast('স্ক্রিন শেয়ার চালু করা যায়নি।'); }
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
  ringStop();
  clearTimeout(ringTimer);
  clearInterval(tick);
  tick = null;
  try { active?.room?.disconnect(); } catch { /* ignore */ }
  active = null;
  incoming = null;
  if (overlay) hide();
  if (msg) toast(msg);
}

// Native push চাপলে চলমান ringing কল খোলা
export async function openPendingIncoming() { await checkPending(); }
