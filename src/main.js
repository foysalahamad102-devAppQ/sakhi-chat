import './style.css';
import { createClient } from '@supabase/supabase-js';
import { initCalls, startCall, stopCalls, openPendingIncoming } from './calls.js';
import { initNativePush, removeNativePush } from './native-push.js';
import { initGroupCalls, startGroupCall, destroyGroupCalls } from './groupcall.js';
import { loadCallHistory, renderCallHistory } from './callhistory.js';
import { crowd } from './crowd.js';
import { registerSW, pushSupported, pushEnabled, enablePush, removePush } from './push.js';
import { mountSlots, isAdmin, openAdmin } from './cms.js';
import { T, THEMES } from './strings.js';
import { applyTheme, floaters, getTheme, setTheme } from './fx.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const app = document.getElementById('app');
applyTheme(getTheme()); // বেরি ডিফল্ট থিম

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
  recovering: false, // পাসওয়ার্ড-রিসেট লিংকে ঢুকলে true
};
const urlCache = new Map();

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (s) => (s || '?').trim().charAt(0).toUpperCase();
const hhmm = (d) => new Date(d).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });

// ---------- boot ----------
sb.auth.onAuthStateChange((_e, session) => {
  state.me = session?.user ?? null;
  if (_e === 'PASSWORD_RECOVERY') { state.recovering = true; renderNewPassword(); }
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
  if (state.recovering) return renderNewPassword();
  if (!state.me) return renderAuth();
  const { data } = await sb.from('profiles').select('*').eq('id', state.me.id).maybeSingle();
  state.profile = data;
  if (!data) return renderProfileSetup();
  await loadConvs();
  initCalls({ sb, getMe: () => state.me, getConvs: () => state.convs, reloadConvs: loadConvs });
  initGroupCalls(sb, { id: state.me.id, name: state.profile.display_name || state.profile.username, avatar: null });
  initNativePush(sb, state.me.id, () => openPendingIncoming());
  renderList();
  const deep = new URLSearchParams(location.search).get('c');
  if (deep) {
    history.replaceState({}, '', '/');
    openFromNotification(deep);
  }
}

// ---------- auth ----------
const HEART_LOGO = `<svg class="lv-logo" viewBox="0 0 140 128" width="132" height="120" aria-hidden="true">
  <defs>
    <linearGradient id="hg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7ac3"/><stop offset="1" stop-color="#d12f8d"/></linearGradient>
    <linearGradient id="hg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd3ec"/><stop offset="1" stop-color="#f48fc8"/></linearGradient>
  </defs>
  <path d="M70 124C18 86 3 58 3 38 3 18 20 5 38 5c14 0 26 8 32 20C76 13 88 5 102 5c18 0 35 13 35 33 0 20-15 48-67 86z" fill="url(#hg1)"/>
  <path d="M70 114C26 80 14 56 14 40 14 25 27 15 40 15c12 0 22 7 30 18 8-11 18-18 30-18 13 0 26 10 26 25 0 16-12 40-56 74z" fill="url(#hg2)" opacity=".92"/>
  <path d="M70 100C36 72 28 55 28 43c0-10 8-17 17-17 10 0 18 6 25 15 7-9 15-15 25-15 9 0 17 7 17 17 0 12-8 29-42 57z" fill="#fff4fa" opacity=".9"/>
  <g fill="#d12f8d"><circle cx="55" cy="52" r="11"/><path d="M33 96c2-24 10-33 22-33s20 9 22 33z"/></g>
  <g fill="#b3237b"><circle cx="86" cy="54" r="11"/><path d="M64 96c2-24 10-33 22-33s20 9 22 33z" opacity=".95"/></g>
  <g fill="#fff"><path d="M22 28c-3-4-9-1-6 4l6 6 6-6c3-5-3-8-6-4z" transform="scale(.55) translate(10 10)"/><path d="M110 24c-3-4-9-1-6 4l6 6 6-6c3-5-3-8-6-4z" transform="scale(.55) translate(100 8)"/></g>
</svg>`;
const ICON_MAIL = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3.5"/><path d="M3.5 8l8.5 6 8.5-6"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="3"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/><circle cx="9.6" cy="15.5" r=".6" fill="#fff"/><circle cx="14.4" cy="15.5" r=".6" fill="#fff"/></svg>';
const ICON_EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.7-6.5 10-6.5S22 12 22 12s-3.7 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 4l16 16"/></svg>';

// লগইন, সাইন-আপ ও নতুন পাসওয়ার্ড, তিন স্ক্রিনেরই এক চেহারা: উপরে হৃদয়ের লোগো, নিচে কাচের প্যানেল
function authShell({ title, sub, body, foot = '' }) {
  return `
  <div class="auth lv">
    <div class="cms-slot" data-slot="login_top"></div>
    <div class="lv-hero">${HEART_LOGO}<h1>${title}</h1><p>${sub}</p></div>
    <div class="lv-sheet">
      ${body}
      <div class="lv-foot">${foot}</div>
      <div class="lv-tag">${T.tagline}</div>
      <div class="cms-slot" data-slot="login_bottom"></div>
    </div>
  </div>`;
}

function wireEye() {
  const eye = document.getElementById('eye');
  const pass = document.getElementById('pass');
  if (!eye || !pass) return;
  eye.onclick = () => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    eye.classList.toggle('shown', show);
    eye.setAttribute('aria-label', show ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখান');
  };
}

function renderAuth(mode = 'in', err = '', email = '') {
  let remembered = '';
  try { remembered = localStorage.getItem('sakhi-email') || ''; } catch { /* ignore */ }
  const prefill = email || remembered;
  const signIn = mode === 'in';
  app.innerHTML = authShell({
    title: signIn ? 'আবার স্বাগতম!' : 'অ্যাকাউন্ট খুলুন',
    sub: signIn ? 'চালিয়ে যেতে লগইন করুন' : 'এসো, আমাদের সাথে যোগ দাও',
    body: `
      <label class="lv-lab" for="email">ইমেইল</label>
      <div class="lv-field">${ICON_MAIL}<input id="email" type="email" placeholder="you@example.com" autocomplete="email" value="${esc(prefill)}" /></div>
      <label class="lv-lab" for="pass">পাসওয়ার্ড</label>
      <div class="lv-field">${ICON_LOCK}<input id="pass" type="password" placeholder="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)" autocomplete="${signIn ? 'current-password' : 'new-password'}" />
        <button type="button" class="lv-eye" id="eye" aria-label="পাসওয়ার্ড দেখান">${ICON_EYE}</button></div>
      ${signIn
        ? `<div class="lv-opts"><label class="lv-chk"><input type="checkbox" id="rem" ${remembered ? 'checked' : ''} /> <i></i> মনে রাখো</label>
            <button type="button" class="lv-forgot" id="forgot">পাসওয়ার্ড ভুলে গেছ?</button></div>`
        : `<label class="lv-chk lv-age"><input type="checkbox" id="age" /> <i></i> <span>${T.ageLabel}</span></label>`}
      <div class="error" id="err">${esc(err)}</div>
      <button class="lv-btn" id="go">${signIn ? T.signInBtn : T.signUpBtn}</button>`,
    foot: `${signIn ? 'নতুন?' : 'আগেই যোগ দিয়েছ?'} <button class="link" id="sw">${signIn ? 'অ্যাকাউন্ট খুলুন' : 'লগইন করুন'}</button>`,
  });
  floaters(app.querySelector('.auth'));
  mountSlots(app, sb);
  wireEye();
  document.getElementById('sw').onclick = () => renderAuth(signIn ? 'up' : 'in');
  document.getElementById('forgot')?.addEventListener('click', async () => {
    const mail = document.getElementById('email').value.trim();
    if (!mail) return renderAuth(mode, 'আগে ইমেইলটা লিখুন, তারপর "পাসওয়ার্ড ভুলে গেছ?" চাপুন।');
    const { error } = await sb.auth.resetPasswordForEmail(mail, { redirectTo: location.origin + location.pathname });
    renderAuth(mode, error ? error.message : 'পাসওয়ার্ড বদলানোর লিংক ইমেইলে পাঠানো হয়েছে।', mail);
  });
  const goBtn = document.getElementById('go');
  goBtn.onclick = async () => {
    if (goBtn.disabled) return;
    const mail = document.getElementById('email').value.trim();
    if (!signIn && !document.getElementById('age')?.checked) return renderAuth(mode, T.ageNeeded, mail);
    const password = document.getElementById('pass').value;
    const fn = signIn ? sb.auth.signInWithPassword : sb.auth.signUp;
    goBtn.disabled = true;
    let data, error;
    try { ({ data, error } = await fn.call(sb.auth, { email: mail, password })); }
    catch (e) { return renderAuth(mode, e.message || 'সমস্যা হয়েছে, আবার চেষ্টা করুন।', mail); }
    if (error) return renderAuth(mode, error.message, mail);
    try {
      // "মনে রাখো" শুধু ইমেইল মনে রাখে। পাসওয়ার্ড কখনোই সংরক্ষণ হয় না।
      if (signIn && document.getElementById('rem')?.checked) localStorage.setItem('sakhi-email', mail);
      else if (signIn) localStorage.removeItem('sakhi-email');
    } catch { /* ignore */ }
    if (!data.session) return renderAuth('in', 'ইমেইলে পাঠানো লিংকে ভেরিফাই করে তারপর লগইন করুন।', mail);
    state.me = data.session.user;
    route();
  };
}

// পাসওয়ার্ড-রিসেট লিংকে ঢুকলে এই স্ক্রিন আসে
function renderNewPassword(err = '') {
  app.innerHTML = authShell({
    title: 'নতুন পাসওয়ার্ড',
    sub: 'একটা নতুন পাসওয়ার্ড বেছে নিন',
    body: `
      <label class="lv-lab" for="pass">নতুন পাসওয়ার্ড</label>
      <div class="lv-field">${ICON_LOCK}<input id="pass" type="password" placeholder="কমপক্ষে ৬ অক্ষর" autocomplete="new-password" />
        <button type="button" class="lv-eye" id="eye" aria-label="পাসওয়ার্ড দেখান">${ICON_EYE}</button></div>
      <div class="error" id="err">${esc(err)}</div>
      <button class="lv-btn" id="go">পাসওয়ার্ড বদলাও</button>`,
  });
  mountSlots(app, sb);
  wireEye();
  const goBtn = document.getElementById('go');
  goBtn.onclick = async () => {
    if (goBtn.disabled) return;
    const password = document.getElementById('pass').value;
    if (password.length < 6) return renderNewPassword('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    goBtn.disabled = true;
    let error;
    try { ({ error } = await sb.auth.updateUser({ password })); }
    catch (e) { return renderNewPassword(e.message || 'সমস্যা হয়েছে, আবার চেষ্টা করুন।'); }
    if (error) return renderNewPassword(error.message);
    state.recovering = false;
    history.replaceState({}, '', location.pathname);
    route();
  };
}

// ---------- auth (আগের ডিজাইন, additive নিয়মে সংরক্ষিত; এখন ডাকা হয় না) ----------
function renderAuthBeforeBerry(mode = 'in', err = '') {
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
      <button class="iconbtn" id="theme" title="থিম বদলান">🎨</button>
      <button class="iconbtn" id="bell" title="নোটিফিকেশন">🔔</button>
      <button class="iconbtn" id="gcall" title="গ্রুপ কল">👥</button>
      <button class="iconbtn" id="chist" title="কল হিস্ট্রি">🕘</button>
      <button class="iconbtn" id="new" title="নতুন চ্যাট">＋</button>
      <button class="iconbtn" id="admin" title="অ্যাডমিন প্যানেল" hidden>⚙️</button>
      <button class="iconbtn" id="out" title="লগআউট">⎋</button>
    </div>
    <button id="myprofile" style="display:flex;gap:12px;align-items:center;width:calc(100% - 28px);margin:10px 14px;padding:12px;border:0;border-radius:16px;background:var(--surface);color:var(--text);text-align:left">
      <span class="avatar">${esc(initial(state.profile.display_name || state.profile.username))}</span>
      <span><b>${esc(state.profile.display_name || state.profile.username)}</b><br><small>@${esc(state.profile.username)} · আমার প্রোফাইল</small></span>
    </button>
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
  document.getElementById('myprofile').onclick = async () => {
    const name = prompt(`আমার প্রোফাইল\nইউজারনেম: @${state.profile.username}\nইমেইল: ${state.me.email || ''}\n\nনাম বদলাতে নতুন নাম লিখুন:`, state.profile.display_name || '');
    if (name === null || !name.trim()) return;
    const { error } = await sb.from('profiles').update({ display_name: name.trim() }).eq('id', state.me.id);
    if (error) return alert(error.message);
    state.profile.display_name = name.trim();
    renderList();
  };
  const themeBtn = document.getElementById('theme');
  const paintThemeBtn = () => {
    const t = THEMES.find((x) => x.id === getTheme());
    themeBtn.title = `থিম: ${t?.name || ''} (বদলাতে চাপুন)`;
  };
  paintThemeBtn();
  themeBtn.onclick = () => {
    const i = THEMES.findIndex((x) => x.id === getTheme());
    setTheme(THEMES[(i + 1) % THEMES.length].id);
    paintThemeBtn();
  };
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
  document.getElementById('out').onclick = async () => { destroyGroupCalls(); stopCalls(); await removeNativePush(sb); await removePush(sb); await sb.auth.signOut(); state.me = null; urlCache.clear(); renderAuth(); };
  document.getElementById('new').onclick = async () => {
    const u = prompt('যার সাথে কথা বলতে চান তার ইউজারনেম:');
    if (!u) return;
    const { data, error } = await sb.rpc('start_direct_chat', { other_username: u.replace(/^@/, '') });
    if (error) return renderList(error.message);
    await loadConvs();
    openChat(data);
  };
  document.getElementById('gcall').onclick = () => {
    const people = state.convs.filter((c) => c.otherId);
    if (!people.length) return alert('আগে কারো সঙ্গে চ্যাট শুরু করুন, তারপর গ্রুপ কল করা যাবে।');
    const box = document.createElement('div');
    box.className = 'modal';
    box.innerHTML = `<div class="sheet"><h3>গ্রুপ কল — কাদের ডাকবেন?</h3>
      ${people.map((c) => `<label style="display:flex;gap:10px;align-items:center;padding:8px 0"><input type="checkbox" value="${c.otherId}" data-name="${esc(c.name)}"> ${esc(c.name)}</label>`).join('')}
      <div style="display:flex;gap:10px;margin-top:14px"><button class="primary" id="gc-audio">📞 অডিও</button><button class="primary" id="gc-video">🎥 ভিডিও</button><button id="gc-x">বাতিল</button></div></div>`;
    document.body.appendChild(box);
    const go = (type) => {
      const sel = [...box.querySelectorAll('input:checked')].map((i) => ({ id: i.value, name: i.dataset.name, avatar: null }));
      box.remove();
      if (!sel.length) return alert('কমপক্ষে একজনকে বেছে নিন।');
      startGroupCall(sel, type, 'গ্রুপ কল');
    };
    box.querySelector('#gc-audio').onclick = () => go('audio');
    box.querySelector('#gc-video').onclick = () => go('video');
    box.querySelector('#gc-x').onclick = () => box.remove();
  };
  document.getElementById('chist').onclick = async () => {
    const box = document.createElement('div');
    box.className = 'modal';
    box.innerHTML = `<div class="sheet" style="max-height:85vh;overflow:auto"><h3>কল হিস্ট্রি</h3><div id="chist-list">লোড হচ্ছে…</div><button id="chist-x" style="margin-top:12px">বন্ধ করুন</button></div>`;
    document.body.appendChild(box);
    box.querySelector('#chist-x').onclick = () => box.remove();
    const items = await loadCallHistory(sb, state.me.id, state.convs);
    renderCallHistory(box.querySelector('#chist-list'), items, { onCallBack: (it) => { box.remove(); startCall(it.convId, it.type, it.name); } });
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
