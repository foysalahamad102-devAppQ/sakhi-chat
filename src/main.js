import './style.css';
import { createClient } from '@supabase/supabase-js';
import { initCalls, startCall, stopCalls } from './calls.js';
import { crowd } from './crowd.js';
import { registerSW, pushSupported, pushEnabled, enablePush, removePush } from './push.js';
import { mountSlots, isAdmin, openAdmin } from './cms.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const app = document.getElementById('app');

if (!url || !key) {
  app.innerHTML = `<div class="auth"><h1>সেটআপ বাকি</h1>
  <p>.env ফাইলে VITE_SUPABASE_URL ও VITE_SUPABASE_ANON_KEY দিন (README দেখুন), তারপর অ্যাপ আবার চালু করুন।</p></div>`;
  throw new Error('Missing Supabase env');
}

const sb = createClient(url, key);
const EMOJIS = ['❤️', '😂', '😮', '😢', '😡', '👍'];

const state = {
  me: null,
  profile: null,
  convs: [],
  current: null, // { id, name }
  msgs: [],
  reacts: {}, // message_id -> [{user_id, emoji}]
  channel: null,
  pickerFor: null,
  recorder: null,
};
const urlCache = new Map();

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (s) => (s || '?').trim().charAt(0).toUpperCase();
const hhmm = (d) => new Date(d).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });

// ---------- boot ----------
sb.auth.onAuthStateChange((_e, session) => {
  state.me = session?.user ?? null;
});

registerSW();
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.conv && state.me && state.profile) openFromNotification(e.data.conv);
});

async function openFromNotification(id) {
  if (!state.convs.some((c) => c.id === id)) await loadConvs();
  if (state.convs.some((c) => c.id === id)) openChat(id);
}

(async function boot() {
  const { data } = await sb.auth.getSession();
  state.me = data.session?.user ?? null;
  route();
})();

async function route() {
  if (!state.me) return renderAuth();
  const { data } = await sb.from('profiles').select('*').eq('id', state.me.id).maybeSingle();
  state.profile = data;
  if (!data) return renderProfileSetup();
  await loadConvs();
  initCalls({ sb, getMe: () => state.me, getConvs: () => state.convs, reloadConvs: loadConvs });
  renderList();
  const deep = new URLSearchParams(location.search).get('c');
  if (deep) {
    history.replaceState({}, '', '/');
    openFromNotification(deep);
  }
}

// ---------- auth ----------
function renderAuth(mode = 'in', err = '') {
  app.innerHTML = `
  <div class="auth">
    <div class="cms-slot" data-slot="login_top"></div>
    <h1>সখী চ্যাট</h1>
    <p>আপনার নিরাপদ, প্রাইভেট কথা বলার জায়গা।</p>
    <input class="field" id="email" type="email" placeholder="ইমেইল" autocomplete="email" />
    <input class="field" id="pass" type="password" placeholder="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" />
    <div class="error" id="err">${esc(err)}</div>
    <button class="primary" id="go">${mode === 'in' ? 'লগইন' : 'অ্যাকাউন্ট খুলুন'}</button>
    <button class="link" id="sw">${mode === 'in' ? 'নতুন? অ্যাকাউন্ট খুলুন' : 'আগে থেকেই অ্যাকাউন্ট আছে? লগইন'}</button>
    <div class="cms-slot" data-slot="login_bottom"></div>
  </div>`;
  crowd(app.querySelector('.auth'));
  mountSlots(app, sb);
  document.getElementById('sw').onclick = () => renderAuth(mode === 'in' ? 'up' : 'in');
  document.getElementById('go').onclick = async () => {
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('pass').value;
    const fn = mode === 'in' ? sb.auth.signInWithPassword : sb.auth.signUp;
    const { data, error } = await fn.call(sb.auth, { email, password });
    if (error) return renderAuth(mode, error.message);
    if (!data.session) return renderAuth('in', 'ইমেইলে পাঠানো লিংকে ভেরিফাই করে তারপর লগইন করুন।');
    state.me = data.session.user;
    route();
  };
}

function renderProfileSetup(err = '') {
  app.innerHTML = `
  <div class="auth">
    <h1>প্রোফাইল</h1>
    <p>ইউজারনেম দিয়ে অন্যরা আপনাকে খুঁজে পাবে। আসল নাম দেওয়া জরুরি নয়।</p>
    <input class="field" id="un" placeholder="ইউজারনেম (a-z, 0-9, _ ; ৩-২০ অক্ষর)" autocapitalize="off" />
    <input class="field" id="dn" placeholder="ডাকনাম (ঐচ্ছিক)" />
    <div class="error">${esc(err)}</div>
    <button class="primary" id="save">সেভ করুন</button>
  </div>`;
  document.getElementById('save').onclick = async () => {
    const username = document.getElementById('un').value.trim().toLowerCase();
    const display_name = document.getElementById('dn').value.trim() || username;
    const { error } = await sb.from('profiles').insert({ id: state.me.id, username, display_name });
    if (error) return renderProfileSetup(error.message.includes('duplicate') ? 'এই ইউজারনেম আগে থেকেই আছে।' : 'ইউজারনেম ঠিক নয় বা সমস্যা হয়েছে।');
    route();
  };
}

// ---------- conversation list ----------
async function loadConvs() {
  const { data } = await sb
    .from('conversation_members')
    .select('conversation_id, conversations(id, conversation_members(user_id, profiles(username, display_name)))')
    .eq('user_id', state.me.id);
  state.convs = (data || []).map((row) => {
    const others = (row.conversations?.conversation_members || []).filter((m) => m.user_id !== state.me.id);
    const p = others[0]?.profiles;
    return { id: row.conversation_id, name: p?.display_name || p?.username || 'অজানা', username: p?.username, otherId: others[0]?.user_id };
  });
}

function renderList(err = '') {
  leaveChat();
  app.innerHTML = `
  <div class="screen">
    <div class="topbar">
      <h1>চ্যাট</h1>
      <button class="iconbtn" id="bell" title="নোটিফিকেশন">🔔</button>
      <button class="iconbtn" id="new" title="নতুন চ্যাট">＋</button>
      <button class="iconbtn" id="admin" title="অ্যাডমিন প্যানেল" hidden>⚙️</button>
      <button class="iconbtn" id="out" title="লগআউট">⎋</button>
    </div>
    <div class="cms-slot" data-slot="home_top"></div>
    <div class="error" style="padding:0 14px">${esc(err)}</div>
    <div class="list">
      ${state.convs.length
        ? state.convs.map((c) => `<div class="row" data-id="${c.id}"><div class="avatar">${esc(initial(c.name))}</div>
            <div><b>${esc(c.name)}</b><small>@${esc(c.username)}</small></div></div>`).join('')
        : `<div class="empty">এখনো কোনো চ্যাট নেই।<br/>＋ চেপে ইউজারনেম দিয়ে কথা শুরু করুন।<br/><br/>আপনার ইউজারনেম: <b>@${esc(state.profile.username)}</b></div>`}
    </div>
    <div class="cms-slot" data-slot="home_bottom"></div>
  </div>`;
  mountSlots(app, sb);
  isAdmin(sb, state.me.id).then((ok) => {
    const b = document.getElementById('admin');
    if (ok && b) { b.hidden = false; b.onclick = () => openAdmin(sb, () => renderList()); }
  });
  const bell = document.getElementById('bell');
  if (pushSupported()) {
    pushEnabled().then((on) => { bell.textContent = on ? '🔔' : '🔕'; });
    bell.onclick = async () => {
      try {
        if (await pushEnabled()) { await removePush(sb); bell.textContent = '🔕'; alert('এই ডিভাইসে নোটিফিকেশন বন্ধ করা হয়েছে।'); }
        else { await enablePush(sb); bell.textContent = '🔔'; alert('নোটিফিকেশন চালু হয়েছে।'); }
      } catch (e) { alert(e.message || 'নোটিফিকেশন চালু করা যায়নি।'); }
    };
  } else {
    bell.onclick = () => alert('নোটিফিকেশনের জন্য VAPID কী সেট করতে হবে (README দেখুন) এবং ব্রাউজারকে পুশ সমর্থন করতে হবে।');
  }
  document.getElementById('out').onclick = async () => { stopCalls(); await removePush(sb); await sb.auth.signOut(); state.me = null; urlCache.clear(); renderAuth(); };
  document.getElementById('new').onclick = async () => {
    const u = prompt('যার সাথে কথা বলতে চান তার ইউজারনেম:');
    if (!u) return;
    const { data, error } = await sb.rpc('start_direct_chat', { other_username: u.replace(/^@/, '') });
    if (error) return renderList(error.message);
    await loadConvs();
    openChat(data);
  };
  app.querySelectorAll('.row').forEach((r) => (r.onclick = () => openChat(r.dataset.id)));
}

// ---------- chat ----------
async function openChat(id) {
  const c = state.convs.find((x) => x.id === id);
  state.current = { id, name: c?.name || 'চ্যাট', otherId: c?.otherId };
  state.msgs = [];
  state.reacts = {};
  state.pickerFor = null;
  renderChatShell();
  await loadMessages();
  subscribe();
}

function leaveChat() {
  if (state.channel) { sb.removeChannel(state.channel); state.channel = null; }
  state.current = null;
}

async function loadMessages() {
  const { data } = await sb.from('messages').select('*').eq('conversation_id', state.current.id)
    .order('created_at', { ascending: true }).limit(300);
  state.msgs = data || [];
  await loadReactions();
}

async function loadReactions() {
  const ids = state.msgs.map((m) => m.id);
  state.reacts = {};
  if (ids.length) {
    const { data } = await sb.from('reactions').select('*').in('message_id', ids);
    (data || []).forEach((r) => (state.reacts[r.message_id] ||= []).push(r));
  }
  renderMessages();
}

function subscribe() {
  const id = state.current.id;
  state.channel = sb
    .channel('chat-' + id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` }, (p) => {
      if (!state.msgs.some((m) => m.id === p.new.id)) state.msgs.push(p.new);
      renderMessages();
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (p) => {
      state.msgs = state.msgs.filter((m) => m.id !== p.old.id);
      renderMessages();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, () => loadReactions())
    .subscribe();
}

function renderChatShell() {
  app.innerHTML = `
  <div class="screen">
    <div class="topbar">
      <button class="iconbtn" id="back">←</button>
      <div class="avatar" style="width:36px;height:36px">${esc(initial(state.current.name))}</div>
      <h1>${esc(state.current.name)}</h1>
      <button class="iconbtn" id="acall" title="অডিও কল">📞</button>
      <button class="iconbtn" id="vcall" title="ভিডিও কল">📹</button>
      <button class="iconbtn" id="block" title="ব্লক / রিপোর্ট">⋮</button>
    </div>
    <div class="messages" id="msgs"></div>
    <div class="composer" id="composer">
      <label class="iconbtn" title="ছবি/ভিডিও/অডিও">📎
        <input id="file" type="file" accept="image/*,video/*,audio/*" hidden />
      </label>
      <input type="text" id="txt" placeholder="মেসেজ লিখুন…" />
      <button class="iconbtn" id="mic" title="ভয়েস মেসেজ">🎤</button>
      <button class="iconbtn" id="send" title="পাঠান">➤</button>
    </div>
  </div>`;
  document.getElementById('back').onclick = async () => { await loadConvs(); renderList(); };
  document.getElementById('block').onclick = blockMenu;
  document.getElementById('acall').onclick = () => startCall(state.current.id, 'audio', state.current.name);
  document.getElementById('vcall').onclick = () => startCall(state.current.id, 'video', state.current.name);
  const txt = document.getElementById('txt');
  const send = async () => {
    const body = txt.value.trim();
    if (!body) return;
    txt.value = '';
    await insertMessage({ kind: 'text', body });
  };
  document.getElementById('send').onclick = send;
  txt.onkeydown = (e) => { if (e.key === 'Enter') send(); };
  document.getElementById('file').onchange = onFile;
  document.getElementById('mic').onclick = toggleRecord;
}

async function blockMenu() {
  const a = prompt('লিখুন: 1 = ব্লক করুন, 2 = রিপোর্ট করুন');
  if (a === '1') {
    await sb.from('blocks').insert({ blocked_id: state.current.otherId });
    alert('ব্লক করা হয়েছে।');
  } else if (a === '2') {
    const reason = prompt('কারণ (সংক্ষেপে):') || '';
    await sb.from('reports').insert({ reported_id: state.current.otherId, reason });
    alert('রিপোর্ট জমা হয়েছে।');
  }
}

async function insertMessage(fields) {
  const { data, error } = await sb.from('messages').insert({ conversation_id: state.current.id, ...fields }).select().single();
  if (error) return alert('পাঠানো যায়নি: ' + error.message);
  if (!state.msgs.some((m) => m.id === data.id)) state.msgs.push(data);
  renderMessages();
}

// ---------- media ----------
async function uploadMedia(blob, ext) {
  const path = `${state.current.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from('media').upload(path, blob, { contentType: blob.type || undefined });
  if (error) throw error;
  return path;
}

async function onFile(e) {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 50 * 1024 * 1024) return alert('ফাইল ৫০MB-এর বেশি হওয়া যাবে না।');
  const kind = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : null;
  if (!kind) return alert('শুধু ছবি, ভিডিও বা অডিও পাঠানো যাবে।');
  try {
    const ext = (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
    const media_path = await uploadMedia(f, ext);
    await insertMessage({ kind, media_path });
  } catch (err) { alert('আপলোড ব্যর্থ: ' + err.message); }
}

async function toggleRecord() {
  const mic = document.getElementById('mic');
  if (state.recorder) { state.recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => window.MediaRecorder?.isTypeSupported(m));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      state.recorder = null;
      mic.classList.remove('rec-on');
      mic.textContent = '🎤';
      const type = rec.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type });
      if (blob.size < 800) return; // খুব ছোট রেকর্ডিং বাদ
      try {
        const media_path = await uploadMedia(blob, type.includes('mp4') ? 'm4a' : 'webm');
        await insertMessage({ kind: 'voice', media_path });
      } catch (err) { alert('ভয়েস পাঠানো যায়নি: ' + err.message); }
    };
    rec.start();
    state.recorder = rec;
    mic.classList.add('rec-on');
    mic.textContent = '⏹';
  } catch {
    alert('মাইক্রোফোনের অনুমতি দিন।');
  }
}

async function signed(path) {
  if (urlCache.has(path)) return urlCache.get(path);
  const { data } = await sb.storage.from('media').createSignedUrl(path, 3600);
  if (data?.signedUrl) urlCache.set(path, data.signedUrl);
  return data?.signedUrl;
}

// ---------- reactions ----------
async function react(messageId, emoji) {
  const mine = (state.reacts[messageId] || []).find((r) => r.user_id === state.me.id);
  state.pickerFor = null;
  if (mine && mine.emoji === emoji) {
    await sb.from('reactions').delete().eq('message_id', messageId).eq('user_id', state.me.id);
  } else {
    await sb.from('reactions').upsert({ message_id: messageId, user_id: state.me.id, emoji }, { onConflict: 'message_id,user_id' });
  }
  await loadReactions();
}

// ---------- render messages ----------
function renderMessages() {
  const box = document.getElementById('msgs');
  if (!box) return;
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  box.innerHTML = state.msgs.length
    ? state.msgs.map(msgHtml).join('')
    : '<div class="hint">কথা শুরু করুন 💜</div>';

  box.querySelectorAll('.bubble').forEach((b) => {
    b.onclick = (ev) => {
      if (ev.target.closest('audio,video')) return;
      const id = b.closest('.msg').dataset.id;
      state.pickerFor = state.pickerFor === id ? null : id;
      renderMessages();
    };
  });
  box.querySelectorAll('.picker button').forEach((b) => {
    b.onclick = () => react(b.closest('.msg').dataset.id, b.dataset.e);
  });
  box.querySelectorAll('.chip').forEach((c) => {
    c.onclick = () => react(c.closest('.msg').dataset.id, c.dataset.e);
  });
  box.querySelectorAll('[data-path]').forEach(async (el) => {
    const u = await signed(el.dataset.path);
    if (u) el.src = u;
  });
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function msgHtml(m) {
  const mine = m.sender_id === state.me.id;
  let content = '';
  if (m.kind === 'text') content = esc(m.body);
  else if (m.kind === 'image') content = `<img data-path="${esc(m.media_path)}" alt="ছবি" />`;
  else if (m.kind === 'video') content = `<video data-path="${esc(m.media_path)}" controls playsinline preload="metadata"></video>`;
  else content = `<audio data-path="${esc(m.media_path)}" controls preload="metadata"></audio>`;

  const groups = {};
  (state.reacts[m.id] || []).forEach((r) => (groups[r.emoji] ||= []).push(r));
  const chips = Object.entries(groups).map(([e, rs]) =>
    `<span class="chip ${rs.some((r) => r.user_id === state.me.id) ? 'on' : ''}" data-e="${e}">${e}${rs.length > 1 ? ' ' + rs.length : ''}</span>`).join('');

  const picker = state.pickerFor === m.id
    ? `<div class="picker">${EMOJIS.map((e) => `<button data-e="${e}">${e}</button>`).join('')}</div>` : '';

  return `<div class="msg ${mine ? 'mine' : 'theirs'}" data-id="${m.id}">
    ${picker}
    <div class="bubble">${content}</div>
    ${chips ? `<div class="reacts">${chips}</div>` : ''}
    <div class="time">${hhmm(m.created_at)}</div>
  </div>`;
}
