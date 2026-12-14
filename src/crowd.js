// src/crowd.js  (সংস্করণ ২)
// লগইন স্ক্রিনের উপরে পাঁচ জোড়া নারীর ছোট্ট অ্যানিমেটেড ছবি। সবাই পুরো পোশাকে।
// ভঙ্গি: হাতে হাত, কাঁধে মাথা, জড়িয়ে ধরা, কপালে চুমু, একই ওড়নার নিচে।
// মুখ আঁকা নেই, যাতে যে কেউ নিজেকে খুঁজে পায়।
// 'সাদামাটা' থিমে বা "কম অ্যানিমেশন" সেটিংসে নিজে থেকেই বন্ধ থাকে।

const SKIN = ['#f6d3b8', '#e8b48a', '#c98b5e', '#9a6240', '#6b4128'];
const HAIR = ['#1f1410', '#3b2416', '#6a3a1c', '#8a2b4a', '#222a5c'];
const PRIDE = ['#d52d00', '#ef7627', '#ffffff', '#d162a4', '#a30262'];
const RED = '#d52d00';

// একজন নারী।
// style: dress | pants | kurta | skirt | abaya (লম্বা ঢিলা পোশাক) | saree
// hairStyle: long | bob | curly | short | bun | hijab (hair এর রংটা তখন হিজাবের রং)
// sindoor: true দিলে সিঁথিতে সিঁদুর ও কপালে টিপ
// sleeve: হাতার রং (না দিলে গায়ের রং)
function figure({ skin, hair, hairStyle, style, c1, c2, sleeve, sindoor }) {
  const sl = sleeve || skin;
  const back = {
    long: `<path d="M19 18Q19 6 30 6Q41 6 41 18L43 48Q30 52 17 48Z" fill="${hair}"/>`,
    bob: `<path d="M19 18Q19 6 30 6Q41 6 41 18L42 30Q30 33 18 30Z" fill="${hair}"/>`,
    curly: `<g fill="${hair}"><circle cx="21" cy="14" r="7"/><circle cx="39" cy="14" r="7"/><circle cx="30" cy="9" r="8"/><circle cx="19" cy="24" r="5"/><circle cx="41" cy="24" r="5"/></g>`,
    bun: `<circle cx="30" cy="4" r="5" fill="${hair}"/>`,
    short: '', hijab: '',
  }[hairStyle];
  const arms = `<path d="M23 37Q17 50 20 62M37 37Q43 50 40 62" stroke="${sl}" stroke-width="4.4" stroke-linecap="round" fill="none"/>` +
    `<circle cx="20" cy="62" r="2.4" fill="${skin}"/><circle cx="40" cy="62" r="2.4" fill="${skin}"/>`;
  const legs = (y, col) => `<rect x="23" y="${y}" width="5" height="${104 - y}" rx="2" fill="${col}"/><rect x="32" y="${y}" width="5" height="${104 - y}" rx="2" fill="${col}"/>`;
  const outfit = {
    dress: `${legs(92, skin)}<path d="M22 33H38L40 50L48 92H12L20 50Z" fill="${c1}"/>`,
    skirt: `${legs(88, skin)}<path d="M22 33H38L40 36V58H20V36Z" fill="${c1}"/><path d="M20 56H40L47 88H13Z" fill="${c2}"/>`,
    pants: `<path d="M21 62H39L37 104H31L30 70L29 104H23Z" fill="${c2}"/><path d="M22 33H38L40 36V64H20V36Z" fill="${c1}"/>`,
    kurta: `<path d="M21 74H39L37 104H31L30 80L29 104H23Z" fill="${c2}"/><path d="M22 33H38L41 42L43 78H17L19 42Z" fill="${c1}"/>`,
    abaya: `<path d="M22 33H38L42 44L47 102H13L18 44Z" fill="${c1}"/>`,
    // শাড়ি: কাঁধ থেকে গোড়ালি পর্যন্ত পুরো ঢাকা, আঁচল কাঁধের উপর দিয়ে
    saree: `<path d="M22 33H38L40 50L47 102H13L20 50Z" fill="${c1}"/><rect x="13.6" y="96" width="32.8" height="4" fill="${c2}"/>` +
      `<path d="M22 33H29L41 70L35 74L21 44Z" fill="${c2}"/>`,
  }[style];
  const neck = hairStyle === 'hijab' ? '' : `<rect x="27" y="27" width="6" height="7" fill="${skin}"/>`;
  const head = hairStyle === 'hijab'
    ? `<path d="M17 21Q17 4 30 4Q43 4 43 21Q45 33 41 41L19 41Q15 33 17 21Z" fill="${hair}"/><ellipse cx="30" cy="19" rx="7.3" ry="8.8" fill="${skin}"/>`
    : `<circle cx="30" cy="18" r="10" fill="${skin}"/>` +
      (hairStyle === 'curly' ? '' : `<path d="M20 17Q21 7 30 7Q39 7 40 17Q34 12 30 13Q24 12 20 17Z" fill="${hair}"/>`);
  const mark = sindoor ? `<path d="M30 7.5V11" stroke="${RED}" stroke-width="1.6" stroke-linecap="round"/><circle cx="30" cy="14.5" r="1.2" fill="${RED}"/>` : '';
  return `${back}${arms}${outfit}${neck}${head}${mark}`;
}

const heart = (x, y, col) =>
  `<path class="hrt" transform="translate(${x} ${y}) scale(.7)" d="M0 -2C-4 -8 -12 -2 0 8C12 -2 4 -8 0 -2Z" fill="${col}"/>`;
const arm = (d, col) => `<path d="${d}" stroke="${col}" stroke-width="4.4" stroke-linecap="round" fill="none"/>`;
const wrap = (inner) => `<svg viewBox="-6 -12 100 124">${inner}</svg>`;

// ১) হাতে হাত
const holdHands = (a, b, col) => wrap(
  `<g>${figure(a)}</g><path d="M40 62L48 62" stroke="${a.skin}" stroke-width="4" stroke-linecap="round"/>` +
  `<g transform="translate(28 0)">${figure(b)}</g>${heart(44, -4, col)}`);

// ২) কাঁধে মাথা রেখেছে, অন্যজন কোমর জড়িয়ে ধরেছে
const headRest = (a, b, col) => wrap(
  `<g>${figure(a)}</g><g transform="translate(34 0) rotate(-10 30 104)">${figure(b)}</g>` +
  arm('M38 38Q60 46 58 62', a.sleeve || a.skin) + heart(52, -4, col));

// ৩) জড়িয়ে ধরা
const hug = (a, b, col) => wrap(
  `<g>${figure(a)}</g><g transform="translate(20 0)">${figure(b)}</g>` +
  arm('M38 40Q58 46 56 60', a.sleeve || a.skin) + arm('M40 42Q24 48 28 60', b.sleeve || b.skin) + heart(42, -4, col));

// ৪) কপালে চুমু
const foreheadKiss = (a, b, col) => wrap(
  `<g transform="translate(26 0) rotate(-6 30 104)">${figure(b)}</g><g transform="translate(0 9) rotate(6 30 104)">${figure(a)}</g>` +
  heart(44, 1, col));

// ৫) একই ওড়নার নিচে দুজন
const dupatta = (a, b, cloth) => wrap(
  `<g>${figure(a)}</g><g transform="translate(26 0)">${figure(b)}</g>` +
  `<path d="M4 46Q2 -8 44 -8Q86 -8 84 46Q44 30 4 46Z" fill="${cloth}" fill-opacity=".72" stroke="#fff" stroke-opacity=".6" stroke-width="1"/>` +
  heart(45, 56, '#fff'));

const GROUPS = [
  holdHands(
    { skin: SKIN[1], hair: '#0f766e', hairStyle: 'hijab', style: 'abaya', c1: '#134e4a', sleeve: '#134e4a' },
    { skin: SKIN[3], hair: HAIR[0], hairStyle: 'curly', style: 'pants', c1: PRIDE[3], c2: '#334155' }, PRIDE[3]),
  headRest(
    { skin: SKIN[2], hair: HAIR[0], hairStyle: 'long', style: 'saree', c1: '#b91c5c', c2: '#f5c542', sindoor: true },
    { skin: SKIN[0], hair: '#7c3aed', hairStyle: 'hijab', style: 'abaya', c1: '#4c1d95', sleeve: '#4c1d95' }, PRIDE[0]),
  hug(
    { skin: SKIN[4], hair: HAIR[1], hairStyle: 'bob', style: 'kurta', c1: PRIDE[1], c2: '#ffffff' },
    { skin: SKIN[1], hair: HAIR[4], hairStyle: 'bun', style: 'dress', c1: PRIDE[4], sleeve: PRIDE[4] }, PRIDE[4]),
  foreheadKiss(
    { skin: SKIN[2], hair: HAIR[2], hairStyle: 'long', style: 'saree', c1: '#0e7490', c2: '#fde68a', sindoor: true },
    { skin: SKIN[3], hair: '#be185d', hairStyle: 'hijab', style: 'abaya', c1: '#831843', sleeve: '#831843' }, '#ffffff'),
  dupatta(
    { skin: SKIN[0], hair: HAIR[3], hairStyle: 'short', style: 'pants', c1: '#0ea5a4', c2: '#1e293b' },
    { skin: SKIN[4], hair: HAIR[0], hairStyle: 'curly', style: 'kurta', c1: PRIDE[3], c2: '#ffffff' }, '#6d28d9'),
];

export function crowd(authEl) {
  if (!authEl) return;
  const box = document.createElement('div');
  box.className = 'crowd';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = GROUPS.map((g, i) => `<div class="grp" style="--d:${(i * 0.45).toFixed(2)}s">${g}</div>`).join('');
  const anchor = authEl.querySelector('.flag');
  if (anchor) anchor.after(box); else authEl.prepend(box);
}
