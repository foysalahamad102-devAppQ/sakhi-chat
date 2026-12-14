// Additive: ensure call/media permissions and FCM config exist in the generated
// Android project. Runs after `cap add android` (locally or in CI).
// Idempotent, deletes nothing. android/ is gitignored/generated, so
// google-services.json is kept at the repo root and copied into android/app/
// here; without this the APK builds silently with no push registration.
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';

const path = 'android/app/src/main/AndroidManifest.xml';
if (!existsSync(path)) {
  console.error('AndroidManifest.xml not found — run `npx cap add android` first.');
  process.exit(1);
}
let xml = readFileSync(path, 'utf8');
const perms = [
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.BLUETOOTH_CONNECT',
  'android.permission.VIBRATE',
];
let added = 0;
for (const p of perms) {
  if (!xml.includes(p)) {
    xml = xml.replace(
      /(<manifest[^>]*>)/,
      `$1\n    <uses-permission android:name="${p}" />`
    );
    added++;
  }
}
writeFileSync(path, xml);
console.log(`permissions: ${added} added, ${perms.length - added} already present`);

// --- Firebase Cloud Messaging (closed-app call ringing) ---
if (!existsSync('google-services.json')) {
  console.error('google-services.json not found at repo root — FCM push would not work.');
  process.exit(1);
}
copyFileSync('google-services.json', 'android/app/google-services.json');
console.log('fcm: google-services.json copied to android/app/');

const rootGradlePath = 'android/build.gradle';
let rootGradle = readFileSync(rootGradlePath, 'utf8');
if (!rootGradle.includes('com.google.gms:google-services')) {
  rootGradle = rootGradle.replace(
    /(classpath\s+['"]com\.android\.tools\.build:gradle:[^'"]+['"])/,
    "$1\n        classpath 'com.google.gms:google-services:4.4.2'"
  );
  if (!rootGradle.includes('com.google.gms:google-services')) {
    console.error('Could not add google-services classpath to android/build.gradle');
    process.exit(1);
  }
  writeFileSync(rootGradlePath, rootGradle);
  console.log('fcm: google-services classpath added to android/build.gradle');
} else {
  console.log('fcm: google-services classpath already present');
}

const appGradlePath = 'android/app/build.gradle';
let appGradle = readFileSync(appGradlePath, 'utf8');
if (!appGradle.includes('com.google.gms.google-services')) {
  appGradle += "\napply plugin: 'com.google.gms.google-services'\n";
  writeFileSync(appGradlePath, appGradle);
  console.log('fcm: google-services plugin applied in android/app/build.gradle');
} else {
  console.log('fcm: google-services plugin already referenced in android/app/build.gradle');
}
