// Additive: ensure call/media permissions exist in the generated AndroidManifest.
// Runs after `cap add android` (locally or in CI). Idempotent, deletes nothing.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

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
