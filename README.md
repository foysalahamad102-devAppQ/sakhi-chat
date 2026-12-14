# সখী চ্যাট (প্রোটোটাইপ v0.1)

ফ্রি টুল দিয়ে বানানো: **Supabase** (লগইন, ডাটাবেস, রিয়েলটাইম, ফাইল স্টোরেজ) + **Vite** (ফ্রন্টএন্ড)।

## যা কাজ করে
- ইমেইল/পাসওয়ার্ড লগইন, ইউজারনেম প্রোফাইল (ফোন নম্বর লাগে না)
- ইউজারনেম দিয়ে ১-ঠু-১ চ্যাট শুরু (ইউজার লিস্ট কেউ দেখতে পারে না)
- রিয়েলটাইম টেক্সট মেসেজ
- মেসেজে ক্লিক করলে ফেসবুক-স্টাইল রিয়াকশন (❤️ 😂 😮 😢 😡 👍)
- ছবি, ভিডিও, অডিও ফাইল পাঠানো (প্রাইভেট স্টোরেজ, সাইন করা লিংক)
- ভয়েস মেসেজ (🎤 চেপে রেকর্ড, আবার চেপে পাঠান)
- ব্লক ও রিপোর্ট
- **পুশ নোটিফিকেশন** (অ্যাপ বন্ধ থাকলেও নতুন মেসেজ ও কলের নোটিফিকেশন; 🔔 বাটনে চালু/বন্ধ)
- **অডিও ও ভিডিও কল** (চ্যাটের উপরে 📞 📹; ধরুন/কাটুন, মিউট, ক্যামেরা অন/অফ, টাইমার)

## সেটআপ (১০ মিনিট)
1. https://supabase.com এ ফ্রি অ্যাকাউন্ট খুলে নতুন প্রজেক্ট বানান।
2. **SQL Editor** এ `supabase/schema.sql` এর পুরোটা পেস্ট করে Run করুন।
3. **Authentication > Providers > Email** এ টেস্টের সময় "Confirm email" বন্ধ রাখতে পারেন।
4. **Project Settings > API** থেকে Project URL ও anon key কপি করুন।
5. `.env.example` কপি করে `.env` নাম দিন, দুটো মান বসান।
6. টার্মিনালে:
   ```
   npm install
   npm run dev
   ```
7. ব্রাউজারে খুলুন। দুটো আলাদা ব্রাউজার/ইনকগনিটো উইন্ডোতে দুটো অ্যাকাউন্ট বানিয়ে চ্যাট টেস্ট করুন।

ফোনে টেস্ট করতে `npm run dev` এর দেওয়া Network লিংক খুলুন। মাইক্রোফোনের জন্য পরে HTTPS লাগবে, তাই Vercel/Netlify/Cloudflare Pages-এ ফ্রি ডিপ্লয় করুন (`npm run build`, তারপর `dist` ফোল্ডার)।

## কল সেটআপ (LiveKit ফ্রি টিয়ার)
1. https://cloud.livekit.io এ ফ্রি প্রজেক্ট বানান। Settings থেকে **WebSocket URL** (wss://...), **API Key**, **API Secret** নিন।
2. Supabase SQL Editor এ `supabase/calls.sql` Run করুন।
3. Supabase CLI দিয়ে (https://supabase.com/docs/guides/cli):
   ```
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase secrets set LIVEKIT_URL=wss://xxx.livekit.cloud LIVEKIT_API_KEY=xxx LIVEKIT_API_SECRET=xxx
   supabase functions deploy livekit-token
   ```
4. দুই ডিভাইসে লগইন করে একজন 📞 বা 📹 চাপুন। অন্যজনের স্ক্রিনে কল আসবে।

**মনে রাখুন:** কল ও ক্যামেরা/মাইকের জন্য HTTPS দরকার (localhost বাদে)।

## পুশ নোটিফিকেশন সেটআপ
1. VAPID কী বানান (এক কমান্ডে, কোনো অ্যাকাউন্ট লাগে না):
   ```
   npx web-push generate-vapid-keys
   ```
   Public ও Private দুটি কী পাবেন। **Private কী কারও সাথে শেয়ার করবেন না, গিটে দেবেন না।**
2. `.env`-এ `VITE_VAPID_PUBLIC_KEY=<Public কী>` বসান (হোস্টিং এনভায়রনমেন্টেও দিন)।
3. Supabase SQL Editor এ `supabase/push.sql` চালান (টেবিল ও ফাংশন তৈরি হবে)।
4. সিক্রেট ও ফাংশন ডিপ্লয় (WEBHOOK_SECRET নিজে একটি লম্বা র‍্যান্ডম স্ট্রিং বানান):
   ```
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com WEBHOOK_SECRET=...
   supabase functions deploy send-push --no-verify-jwt
   ```
5. `push.sql`-এর নিচের কমেন্ট করা দুটি ট্রিগার আনকমেন্ট করে YOUR_PROJECT_REF ও YOUR_WEBHOOK_SECRET বসিয়ে SQL Editor-এ চালান।
6. অ্যাপে লগইন করে চ্যাট লিস্টের 🔔 চাপুন, অনুমতি দিন। তারপর অ্যাপ বন্ধ করে অন্য ডিভাইস থেকে মেসেজ/কল করুন।

**iPhone:** পুশ শুধু হোম স্ক্রিনে যোগ করা অ্যাপে চলে (Safari > Share > Add to Home Screen, iOS 16.4+)।
**গোপনীয়তা:** নোটিফিকেশনে শুধু "নতুন মেসেজ" / "ইনকামিং কল" দেখায়, নাম বা লেখা নয়।
**সীমাবদ্ধতা:** ওয়েব পুশে ফোনের নেটিভ কলের মতো ফুল-স্ক্রিন রিং হয় না; সেটা নেটিভ অ্যাপে (Capacitor + CallKit/ConnectionService) করতে হবে।

## পরের ধাপ
1. অ্যাপ লক (পিন), স্ক্রিনশন ব্লক (Flutter/React Native অ্যাপে)
3. এন্ড-টু-এন্ড এনক্রিপশন
4. গ্রুপ চ্যাট, পুশ নোটিফিকেশন, মেসেজ ডিলিট/রিড রিসিপ্ট
5. ভেরিফিকেশন সিস্টেম

## নিরাপত্তা নোট
- সব টেবিলে Row Level Security চালু: শুধু চ্যাটের সদস্যরা মেসেজ ও ফাইল দেখতে পারে।
- মেসেজ এখনো E2E এনক্রিপ্টেড নয় (সার্ভারে সাধারণভাবে থাকে)। সংবেদনশীল ব্যবহারের আগে E2E যোগ করুন।
- Supabase প্রজেক্টের রিজিয়ন বেছে নেওয়ার সময় গোপনীয়তা ও আইনি ঝুঁকি বিবেচনা করুন।
