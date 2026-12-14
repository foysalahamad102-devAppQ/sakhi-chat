# Sakhi Chat — TESTING

তারিখ: 2026-12-14

## যা পরীক্ষা হয়েছে (Supabase/LiveKit ছাড়া)
- [x] ZIP থেকে `~/workspace/sakhi-chat/`-এ সাজানো (17 ফাইল + পরে যোগ করা ফাইল)
- [x] `npm install` সফল (34 প্যাকেজ, `package-lock.json` তৈরি)
- [x] `npm run build` সফল — env ছাড়া: `dist/index.html` 0.52 kB, JS 0.96 kB (সেটআপ বাকি বার্তা দেখায়)
- [x] ডামি env দিয়ে build সফল — মূল JS 253.76 kB (gzip 68.83 kB), LiveKit lazy chunk 622.32 kB (gzip 165.47 kB); শুধু chunk-size সতর্কতা
- [x] `node --check`: src/main.js, src/calls.js, src/push.js, public/sw.js — সব পাস
- [x] লোকাল preview: `/` HTTP 200, শিরোনাম "সখী চ্যাট", manifest HTTP 200
- [x] কোডে `console.log`, `service_role`, analytics/tracker পাওয়া যায়নি (grep)
- [x] সব টেবিলে RLS চালু আছে (schema/calls/push SQL পড়ে যাচাই)
- [x] `.gitignore` যোগ করা হয়েছে (.env, node_modules, dist) — আগে ছিল না

## যা পরীক্ষা হয়নি (Supabase/LiveKit লাগবে)
- [ ] সাইন-আপ, প্রোফাইল, লগইন/লগআউট
- [ ] রিয়েলটাইম মেসেজ, রিয়াকশন, মিডিয়া, ভয়েস মেসেজ
- [ ] অডিও/ভিডিও কল (LiveKit)
- [ ] পুশ নোটিফিকেশন (VAPID + Edge Function)
- [ ] তৃতীয় অ্যাকাউন্ট দিয়ে RLS পরীক্ষা
- [ ] ব্লক করলে মেসেজ আটকায় কিনা — fix তৈরি: `supabase/fix-block-messages.sql`, এখনো চালানো হয়নি

## জানা সমস্যা (গাইড অনুযায়ী, কোডে দেখা)
- messages insert নীতিতে ব্লক যাচাই ছিল না → আলাদা fix ফাইল যোগ করা হয়েছে, আসল ফাইল বদলানো হয়নি
- Realtime DELETE-এ filter নেই, তবে handler শুধু স্থানীয় তালিকায় থাকা id মুছে — অন্য চ্যাটের মেসেজ মুছবে না, শুধু অকারণ re-render হতে পারে
- পুরনো মেসেজ pagination নেই (শেষ 300টি, `src/main.js` loadMessages)
- iOS Safari ভয়েস mimeType আসল ডিভাইসে পরীক্ষা বাকি
- E2EE এখনো নেই — সার্ভারে মেসেজ পড়া সম্ভব, "সম্পূর্ণ প্রাইভেট" বলা যাবে না

## পরের ধাপ (মালিককে নিজে করতে হবে)
1. Supabase ফ্রি অ্যাকাউন্ট + নতুন প্রজেক্ট (রিজিয়ন বাংলাদেশের বাইরে, যেমন Singapore)
2. SQL Editor-এ ক্রমে চালানো: `supabase/schema.sql` → `supabase/calls.sql` → `supabase/push.sql` → `supabase/fix-block-messages.sql`
3. LiveKit Cloud ফ্রি প্রজেক্ট; secrets Supabase-এ বসিয়ে `livekit-token` ও `send-push` Edge Function deploy
4. `.env.example` কপি করে `.env`-এ Project URL + anon key + VAPID public key (চ্যাটে পাঠাবেন না)
5. তারপর দুই অ্যাকাউন্টে পুরো চেকলিস্ট পরীক্ষা
