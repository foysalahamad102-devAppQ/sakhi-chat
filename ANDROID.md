# সখী চ্যাট — Android (Capacitor)

- appId: `com.sakhichat.app`, appName: সখী চ্যাট, webDir: `dist`
- Capacitor 9.2.0 (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`, `@capacitor/assets`)

## APK বানানো (GitHub Actions — সহজ পথ)
1. সোর্স ফাইলগুলো রেপোর রুটে রাখুন (শুধু ZIP রাখলে workflow চলবে না)।
2. রেপো Secrets-এ বসান: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon/publishable key — service-role কখনো নয়), চাইলে `VITE_VAPID_PUBLIC_KEY`।
3. Actions → "Build Sakhi Chat APK" → Run workflow। শেষ হলে artifact `sakhi-chat-debug-apk` ডাউনলোড করুন (14 দিন থাকে)।
   Workflow নিজে করে: `npm ci` → web build → `cap add android` → permission patch → icon/splash → `cap sync` → `assembleDebug`।

## লোকালে
```
npm install
npm run android:sync     # web build + cap sync
npm run android:apk      # debug APK (Android SDK/JDK 21 লাগবে)
```
`android/` ফোল্ডার CI-তে তৈরি হয়, তাই `.gitignore`-এ আছে; permission বসায় `scripts/patch-android-permissions.mjs` (CAMERA, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, POST_NOTIFICATIONS, BLUETOOTH_CONNECT)।

## সীমাবদ্ধতা (সত্যি কথা)
- এটা **debug APK** — টেস্টের জন্য; Play Store-এর জন্য signed release (keystore) লাগবে, এখনো নেই।
- ওয়েব push (VAPID/service worker) Android অ্যাপে কাজ করবে না — native push-এর জন্য Firebase FCM + `@capacitor/push-notifications` পরে লাগবে।
- কল (LiveKit) চলতে LiveKit সেটআপ + আসল ডিভাইসে ক্যামেরা/মাইক পরীক্ষা বাকি; এখানে শুধু build/sync যাচাই হয়েছে, ফোনে চালিয়ে দেখা হয়নি।
- আইকন `assets/icon.png` (512px থেকে তৈরি) — ভালো মানের জন্য 1024px আইকন দিলে আবার generate করতে হবে।

## Release signing (v0.6.1+)

CI builds assembleRelease and re-signs with a persistent release keystore stored only in GitHub Actions secrets: ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD. The workflow zipaligns, signs with apksigner, and verifies with apksigner verify --print-certs. Do not rotate these secrets casually: a different key cannot update installed apps. Users on debug-signed v0.6.0 must uninstall once before installing v0.6.1; later release-signed updates install over it.
