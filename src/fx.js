// src/fx.js — থিম ধরে রাখা ও লগইনের ভাসমান হৃদয় (বেরি গাইড অনুযায়ী নতুন)
import { THEMES } from './strings.js';

const KEY = 'sakhi-theme';

// নতুন ইউজার সরাসরি বেরি থিমে ঢুকবেন; আগে বেছে রাখা থিম থাকলে সেটাই থাকবে।
export function getTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    return THEMES.some((t) => t.id === saved) ? saved : 'berry';
  } catch { return 'berry'; }
}

export function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) || THEMES[0];
  document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.color);
  return theme.id;
}

export function setTheme(id) {
  if (!THEMES.some((t) => t.id === id)) return getTheme();
  try { localStorage.setItem(KEY, id); } catch { /* ignore */ }
  return applyTheme(id);
}

// লগইন স্ক্রিনে ধীরে ভেসে ওঠা হৃদয় (সাজসজ্জা মাত্র, স্ক্রিন রিডারে লুকানো)
export function floaters(el) {
  if (!el || el.querySelector('.lv-floaters')) return;
  const box = document.createElement('div');
  box.className = 'lv-floaters';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = '<span>♥</span><span>♥</span><span>♥</span><span>♥</span><span>♥</span>';
  el.prepend(box);
}
