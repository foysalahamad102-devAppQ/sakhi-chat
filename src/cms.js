// src/cms.js
// অ্যাডমিন প্যানেল থেকে অ্যাপের নানা জায়গায় লেখা, ছবি ও নোটিশ বসানোর ব্যবস্থা।
// ছবিতে ০ থেকে ৩০ পর্যন্ত ঝাপসা (ব্লার) দেওয়া যায়। অ্যাডমিন ছাড়া কেউ কিছু বদলাতে পারে না (ডাটাবেস নিজেই আটকায়)।

const BUCKET = 'site-media';

// অ্যাপের যেসব জায়গায় কিছু বসানো যায়। নতুন জায়গা চাইলে এখানে একটা লাইন যোগ করুন,
// আর অ্যাপের HTML এ  <div class="cms-slot" data-slot="আইডি"></div>  বসিয়ে mountSlots চালান।
export const SLOTS = [
  { id: 'login_top', name: 'লগইন পেজের উপরে' },
  { id: 'login_bottom', name: 'লগইন পেজের নিচে' },
  { id: 'home_top', name: 'হোমের (চ্যাট তালিকার) উপরে' },
  { id: 'home_bottom', name: 'হোমের নিচে' },
];
const KINDS = [
  { id: 'text', name: 'লেখা' },
  { id: 'image', name: 'ছবি' },
  { id: 'notice', name: 'নোটিশ (ইউজার বন্ধ করতে পারবে)' },
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clampBlur = (n) => Math.max(0, Math.min(30, Number(n) || 0));
const pubUrl = (sb, p) => sb.storage.from(BUCKET).getPublicUrl(p).data.publicUrl;

// ---------- ইউজারদের দেখার অংশ ----------
let cache = null;
let cacheAt = 0;

export async function loadBlocks(sb, force = false) {
  if (!force && cache && Date.now() - cacheAt < 30000) return cache;
  const { data } = await sb.from('site_blocks').select('*').eq('active', true).order('sort').order('created_at');
  cache = data || [];
  cacheAt = Date.now();
  return cache;
}

const dkey = (b) => `cms-x-${b.id}-${b.updated_at}`;
const wasClosed = (b) => { try { return localStorage.getItem(dkey(b)) === '1'; } catch { return false; } };
const markClosed = (b) => { try { localStorage.setItem(dkey(b), '1'); } catch { /* ignore */ } };

function imgHtml(sb, b) {
  if (!b.media_path) return '';
  const blur = clampBlur(b.blur);
  const style = blur ? `filter:blur(${blur}px);transform:scale(1.08)` : '';
  return `<div class="cms-imgwrap"><img src="${esc(pubUrl(sb, b.media_path))}" alt="${esc(b.title || '')}" loading="lazy" style="${style}" /></div>`;
}

function blockHtml(sb, b) {
  const head = b.title ? `<b>${esc(b.title)}</b>` : '';
  const body = b.body ? `<div class="cms-body">${esc(b.body)}</div>` : '';
  if (b.kind === 'notice') {
    return `<div class="cms-notice" data-bid="${b.id}"><div>${head}${body}${imgHtml(sb, b)}</div><button class="cms-x" aria-label="বন্ধ করুন">✕</button></div>`;
  }
  if (b.kind === 'image') return `<div class="cms-block">${imgHtml(sb, b)}${head}${body}</div>`;
  return `<div class="cms-block">${head}${body}</div>`;
}

// root এর ভেতরের সব .cms-slot ভরে দেয়
export function mountSlots(root, sb) {
  injectCss();
  const slots = root.querySelectorAll('.cms-slot');
  if (!slots.length) return;
  loadBlocks(sb).then((all) => {
    slots.forEach((el) => {
      const list = all.filter((b) => b.slot === el.dataset.slot && !(b.kind === 'notice' && wasClosed(b)));
      el.innerHTML = list.map((b) => blockHtml(sb, b)).join('');
      el.querySelectorAll('.cms-notice').forEach((n) => {
        n.querySelector('.cms-x').onclick = () => {
          const b = all.find((x) => x.id === n.dataset.bid);
          if (b) markClosed(b);
          n.remove();
        };
      });
    });
  });
}

export async function isAdmin(sb, uid) {
  if (!uid) return false;
  const { data } = await sb.from('admins').select('user_id').eq('user_id', uid).maybeSingle();
  return !!data;
}

// ---------- অ্যাডমিন প্যানেল ----------
export async function openAdmin(sb, onClose) {
  injectCss();
  const ov = document.createElement('div');
  ov.className = 'cms-admin';
  document.body.appendChild(ov);
  let blocks = [];
  let editing = null; // সম্পাদনার ব্লক (নতুন হলে null)
  let msg = '';

  const slotName = (id) => SLOTS.find((s) => s.id === id)?.name || id;
  const kindName = (id) => KINDS.find((k) => k.id === id)?.name || id;

  async function reload() {
    const { data, error } = await sb.from('site_blocks').select('*').order('slot').order('sort').order('created_at');
    if (error) msg = 'লোড করা যায়নি: ' + error.message;
    blocks = data || [];
    draw();
  }

  function close() {
    ov.remove();
    cache = null; // পরের বার নতুন করে লোড হবে
    onClose?.();
  }

  function draw() {
    const e = editing;
    ov.innerHTML = `
    <div class="cms-panel">
      <div class="cms-top"><h2>অ্যাডমিন প্যানেল</h2><button class="iconbtn" id="cx" title="বন্ধ">✕</button></div>
      ${msg ? `<div class="cms-msg">${esc(msg)}</div>` : ''}
      <form id="cf" class="cms-form">
        <h3>${e ? 'সম্পাদনা' : 'নতুন কিছু যোগ করুন'}</h3>
        <label>কোথায় দেখাবে
          <select id="f-slot">${SLOTS.map((s) => `<option value="${s.id}" ${e?.slot === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label>ধরন
          <select id="f-kind">${KINDS.map((k) => `<option value="${k.id}" ${e?.kind === k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></label>
        <label>শিরোনাম (ঐচ্ছিক)<input class="field" id="f-title" maxlength="200" value="${esc(e?.title)}" /></label>
        <label>লেখা (ঐচ্ছিক)<textarea class="field" id="f-body" rows="3" maxlength="4000">${esc(e?.body)}</textarea></label>
        <label>ছবি (JPG, PNG, WEBP বা GIF; সর্বোচ্চ ৫ MB)<input type="file" id="f-file" accept="image/jpeg,image/png,image/webp,image/gif" /></label>
        <div class="cms-imgwrap cms-prev" id="prev" ${e?.media_path ? '' : 'hidden'}><img id="prev-img" alt="" src="${e?.media_path ? esc(pubUrl(sb, e.media_path)) : ''}" /></div>
        ${e?.media_path ? `<label class="cms-inline"><input type="checkbox" id="f-clear" /> বর্তমান ছবিটা সরিয়ে ফেলুন</label>` : ''}
        <label>ঝাপসা (ব্লার): <b id="bv">${e ? clampBlur(e.blur) : 0}</b> <small>(০ = পরিষ্কার, ৩০ = খুব ঝাপসা)</small>
          <input type="range" id="f-blur" min="0" max="30" value="${e ? clampBlur(e.blur) : 0}" /></label>
        <label>ক্রম (ছোট সংখ্যা আগে দেখায়)<input class="field" id="f-sort" type="number" value="${e?.sort ?? 0}" /></label>
        <label class="cms-inline"><input type="checkbox" id="f-active" ${e ? (e.active ? 'checked' : '') : 'checked'} /> চালু আছে</label>
        <div class="cms-row">
          <button class="primary" type="submit" id="f-save">সেভ করুন</button>
          ${e ? '<button class="link" type="button" id="f-cancel">বাতিল</button>' : ''}
        </div>
      </form>
      <h3>যা যা আছে</h3>
      <div class="cms-list">
        ${blocks.length ? blocks.map((b) => `
          <div class="cms-item ${b.active ? '' : 'off'}" data-id="${b.id}">
            ${b.media_path ? `<div class="cms-thumb"><img src="${esc(pubUrl(sb, b.media_path))}" alt="" style="filter:blur(${Math.min(clampBlur(b.blur), 6)}px)" /></div>` : ''}
            <div class="cms-meta"><b>${esc(b.title || '(শিরোনাম নেই)')}</b>
              <small>${esc(slotName(b.slot))} · ${esc(kindName(b.kind))}${b.media_path ? ` · ব্লার ${clampBlur(b.blur)}` : ''}${b.active ? '' : ' · বন্ধ'}</small></div>
            <div class="cms-act">
              <button class="link" data-a="toggle">${b.active ? 'বন্ধ করুন' : 'চালু করুন'}</button>
              <button class="link" data-a="edit">সম্পাদনা</button>
              <button class="link" data-a="del">মুছুন</button>
            </div>
          </div>`).join('') : '<div class="empty">এখনো কিছু যোগ করা হয়নি।</div>'}
      </div>
    </div>`;

    ov.querySelector('#cx').onclick = close;
    const kind = ov.querySelector('#f-kind');
    const file = ov.querySelector('#f-file');
    const blur = ov.querySelector('#f-blur');
    const prev = ov.querySelector('#prev');
    const prevImg = ov.querySelector('#prev-img');
    const paintBlur = () => {
      const v = clampBlur(blur.value);
      ov.querySelector('#bv').textContent = v;
      prevImg.style.filter = v ? `blur(${v}px)` : '';
      prevImg.style.transform = v ? 'scale(1.08)' : '';
    };
    blur.oninput = paintBlur;
    paintBlur();
    file.onchange = () => {
      const f = file.files[0];
      if (!f) return;
      prevImg.src = URL.createObjectURL(f);
      prev.hidden = false;
      if (kind.value === 'text') kind.value = 'image';
      paintBlur();
    };
    ov.querySelector('#f-cancel')?.addEventListener('click', () => { editing = null; msg = ''; draw(); });

    ov.querySelector('#cf').onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = ov.querySelector('#f-save');
      btn.disabled = true;
      try {
        let media_path = editing?.media_path || null;
        let oldToRemove = null;
        if (ov.querySelector('#f-clear')?.checked) { oldToRemove = media_path; media_path = null; }
        const f = file.files[0];
        if (f) {
          if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type)) throw new Error('শুধু JPG, PNG, WEBP বা GIF ছবি দেওয়া যাবে।');
          if (f.size > 5 * 1024 * 1024) throw new Error('ছবি ৫ MB এর বেশি হওয়া চলবে না।');
          const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[f.type];
          const path = `${crypto.randomUUID()}.${ext}`;
          const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type, cacheControl: '3600' });
          if (up.error) throw up.error;
          if (editing?.media_path) oldToRemove = editing.media_path;
          media_path = path;
        }
        const k = ov.querySelector('#f-kind').value;
        const title = ov.querySelector('#f-title').value.trim();
        const body = ov.querySelector('#f-body').value.trim();
        if (k === 'image' && !media_path) throw new Error('"ছবি" ধরনের জন্য একটা ছবি বেছে নিন।');
        if (!title && !body && !media_path) throw new Error('অন্তত শিরোনাম, লেখা বা ছবির একটা দিন।');
        const row = {
          slot: ov.querySelector('#f-slot').value, kind: k, title: title || null, body: body || null, media_path,
          blur: clampBlur(blur.value), sort: parseInt(ov.querySelector('#f-sort').value, 10) || 0,
          active: ov.querySelector('#f-active').checked, updated_at: new Date().toISOString(),
        };
        const res = editing ? await sb.from('site_blocks').update(row).eq('id', editing.id) : await sb.from('site_blocks').insert(row);
        if (res.error) throw res.error;
        if (oldToRemove) await sb.storage.from(BUCKET).remove([oldToRemove]);
        editing = null;
        msg = 'সেভ হয়েছে ✓';
      } catch (err) {
        msg = err.message || 'সেভ করা যায়নি।';
      }
      await reload();
    };

    ov.querySelectorAll('.cms-item').forEach((row) => {
      const b = blocks.find((x) => x.id === row.dataset.id);
      row.querySelectorAll('[data-a]').forEach((btn) => {
        btn.onclick = async () => {
          const a = btn.dataset.a;
          if (a === 'edit') { editing = b; msg = ''; draw(); ov.querySelector('.cms-panel').scrollTo({ top: 0, behavior: 'smooth' }); }
          if (a === 'toggle') {
            const r = await sb.from('site_blocks').update({ active: !b.active, updated_at: new Date().toISOString() }).eq('id', b.id);
            msg = r.error ? r.error.message : '';
            await reload();
          }
          if (a === 'del') {
            if (!confirm('এটা পাকাপাকিভাবে মুছে ফেলবেন?')) return;
            if (b.media_path) await sb.storage.from(BUCKET).remove([b.media_path]);
            const r = await sb.from('site_blocks').delete().eq('id', b.id);
            msg = r.error ? r.error.message : 'মুছে ফেলা হয়েছে।';
            if (editing?.id === b.id) editing = null;
            await reload();
          }
        };
      });
    });
  }

  draw();
  await reload();
}

// ---------- স্টাইল (একবারই বসে) ----------
let cssDone = false;
function injectCss() {
  if (cssDone) return;
  cssDone = true;
  const s = document.createElement('style');
  s.textContent = `
.cms-slot:empty { display: none; }
.cms-slot { display: flex; flex-direction: column; gap: 8px; padding: 0 14px; margin: 8px 0; }
.auth .cms-slot { padding: 0; }
.cms-block { background: var(--surface, #fff); color: var(--text, #222); border: 1px solid var(--border, #eee); border-radius: 14px; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
.cms-body { white-space: pre-wrap; line-height: 1.5; font-size: 14px; color: var(--muted, #666); }
.cms-imgwrap { overflow: hidden; border-radius: 12px; }
.cms-imgwrap img { width: 100%; max-height: 260px; object-fit: cover; display: block; }
.cms-notice { display: flex; gap: 8px; align-items: flex-start; background: var(--brand-soft, #eee); color: var(--text, #222); border: 1px solid var(--brand, #888); border-radius: 12px; padding: 10px 12px; }
.cms-notice > div { flex: 1; display: flex; flex-direction: column; gap: 4px; }
.cms-x { background: none; border: 0; font-size: 16px; color: inherit; opacity: .7; }
.auth .cms-block, .auth .cms-notice { background: #ffffff26; color: #fff; border-color: #ffffff55; backdrop-filter: blur(4px); }
.auth .cms-body { color: #ffffffdd; }
.cms-admin { position: fixed; inset: 0; z-index: 100; background: #0008; display: flex; justify-content: center; }
.cms-panel { background: var(--bg, #fff); color: var(--text, #222); width: 100%; max-width: 640px; height: 100%; overflow-y: auto; padding: calc(env(safe-area-inset-top, 0px) + 42px) 16px 40px; box-sizing: border-box; }
.cms-top { display: flex; align-items: center; justify-content: space-between; }
.cms-top h2 { margin: 0; font-size: 20px; }
.cms-panel h3 { margin: 18px 0 8px; font-size: 16px; }
.cms-msg { background: var(--brand-soft, #eee); border-radius: 10px; padding: 8px 12px; margin: 8px 0; font-size: 14px; }
.cms-form { display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--border, #eee); border-radius: 14px; padding: 12px; background: var(--surface, #fff); }
.cms-form label { display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
.cms-form select, .cms-form textarea { font: inherit; padding: 10px; border: 1px solid var(--border, #ddd); border-radius: 10px; background: var(--surface, #fff); color: var(--text, #222); }
.cms-inline { flex-direction: row !important; align-items: center; gap: 8px !important; }
.cms-row { display: flex; gap: 10px; align-items: center; }
.cms-prev img { max-height: 180px; }
.cms-item { display: flex; gap: 10px; align-items: center; border: 1px solid var(--border, #eee); border-radius: 12px; padding: 8px; margin-bottom: 8px; background: var(--surface, #fff); }
.cms-item.off { opacity: .55; }
.cms-thumb { width: 56px; height: 56px; border-radius: 10px; overflow: hidden; flex: none; }
.cms-thumb img { width: 100%; height: 100%; object-fit: cover; transform: scale(1.1); }
.cms-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cms-meta small { color: var(--muted, #777); }
.cms-act { display: flex; flex-direction: column; align-items: flex-end; }
.cms-act .link { padding: 2px 4px; font-size: 13px; }
`;
  document.head.appendChild(s);
}
