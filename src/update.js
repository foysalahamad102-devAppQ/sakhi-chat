// In-app update check: compares this build's version with the latest
// GitHub release and, when a newer release exists, shows a dismissible
// banner linking directly to the release APK asset.
//
// Known limits (see report): the unauthenticated GitHub API is rate-limited
// per IP (60/hour), so checks are cached for 12 hours and failures are
// silent; the banner only runs in the native app, so web users and the old
// v0.1.0 build (which has no checker) never see it; and downloading is not
// installing - Android still asks the user to allow the install, and the
// APK must keep the same signing key and appId to upgrade in place.
import pkg from '../package.json';

const CURRENT_VERSION = pkg.version;
const RELEASES_API =
  'https://api.github.com/repos/foysalahamad102-devAppQ/sakhi-chat/releases/latest';
const DOWNLOAD_PREFIX =
  'https://github.com/foysalahamad102-devAppQ/sakhi-chat/releases/download/';
const CACHE_KEY = 'sakhi.updateCheck';
const DISMISSED_KEY = 'sakhi.updateDismissed';
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(value || '').trim());
  return match ? match.slice(1).map(Number) : null;
}

function isNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode / storage disabled: the banner still works for this run.
  }
}

function isNativeApp() {
  if (window.Capacitor?.isNativePlatform?.()) return true;
  if (window.location.protocol === 'capacitor:') return true;
  // Capacitor Android serves the app from https://localhost by default.
  return (
    window.location.hostname === 'localhost' && /Android/i.test(navigator.userAgent)
  );
}

function showBanner(tag, downloadUrl) {
  if (document.getElementById('sakhi-update-banner')) return;
  if (storageGet(DISMISSED_KEY) === tag) return;

  const banner = document.createElement('div');
  banner.id = 'sakhi-update-banner';
  banner.setAttribute('role', 'status');
  banner.style.cssText = [
    'position:fixed',
    'top:calc(env(safe-area-inset-top, 0px) + 10px)',
    'left:10px',
    'right:10px',
    'z-index:9999',
    'display:flex',
    'align-items:center',
    'gap:10px',
    'padding:12px 14px',
    'border-radius:16px',
    'background:linear-gradient(135deg,#8a2575,#c2185b)',
    'color:#fff',
    'box-shadow:0 10px 30px rgba(0,0,0,.35)',
    'font:600 14px/1.35 system-ui,sans-serif',
  ].join(';');

  const text = document.createElement('span');
  text.style.flex = '1';
  text.textContent = `নতুন আপডেট ${tag} পাওয়া গেছে · Update ${tag} available`;

  const download = document.createElement('a');
  download.href = downloadUrl;
  download.target = '_blank';
  download.rel = 'noopener noreferrer';
  download.textContent = 'APK ডাউনলোড';
  download.style.cssText =
    'background:#fff;color:#8a2575;padding:8px 12px;border-radius:999px;text-decoration:none;font-weight:800;white-space:nowrap';

  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'বন্ধ করুন / Dismiss update');
  close.style.cssText =
    'background:transparent;border:0;color:#fff;font-size:16px;padding:4px;cursor:pointer';
  close.addEventListener('click', () => {
    storageSet(DISMISSED_KEY, tag);
    banner.remove();
  });

  banner.append(text, download, close);
  document.body.appendChild(banner);
}

async function fetchLatestRelease() {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const release = await response.json();
    const asset = (release.assets || []).find(
      (item) => item.name === 'sakhi-chat.apk' || item.name?.endsWith('.apk'),
    );
    const url = asset?.browser_download_url || '';
    if (!release.tag_name || !url.startsWith(DOWNLOAD_PREFIX)) return null;
    return { tag: release.tag_name, url };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkForUpdate() {
  if (!isNativeApp()) return;

  let cached = null;
  try {
    cached = JSON.parse(storageGet(CACHE_KEY) || 'null');
  } catch {
    cached = null;
  }

  const fresh =
    cached && Date.now() - Number(cached.at || 0) < CHECK_INTERVAL_MS;
  if (fresh && cached.tag && cached.url) {
    if (isNewer(cached.tag, CURRENT_VERSION)) showBanner(cached.tag, cached.url);
    return;
  }

  const latest = await fetchLatestRelease();
  if (!latest) {
    // Offline or GitHub rate-limited: fall back to a stale cached result.
    if (cached?.tag && cached?.url && isNewer(cached.tag, CURRENT_VERSION)) {
      showBanner(cached.tag, cached.url);
    }
    return;
  }

  storageSet(CACHE_KEY, JSON.stringify({ at: Date.now(), ...latest }));
  if (isNewer(latest.tag, CURRENT_VERSION)) showBanner(latest.tag, latest.url);
}

window.setTimeout(() => {
  checkForUpdate().catch(() => {});
}, 2500);
