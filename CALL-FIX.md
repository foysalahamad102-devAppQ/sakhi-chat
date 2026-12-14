# Sakhi কল ফিক্স — সেটআপ (একবার)

কোড বসানো হয়েছে। কল সত্যি চালু হতে নিচের সার্ভার ধাপগুলো লাগবে — এগুলো ছাড়া "টোকেন" এরর যাবে না।

1. **LiveKit Cloud** (cloud.livekit.io): প্রজেক্ট বানিয়ে Keys থেকে `LIVEKIT_URL` (wss://…), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` নিন। Secret কখনো অ্যাপের কোডে রাখবেন না।
2. **SQL**: Supabase → SQL Editor-এ `supabase/call-fix.sql` চালান (busy অবস্থা, answered_at, FCM token টেবিল)।
3. **Edge Functions deploy**:
   - `supabase functions deploy livekit-token`
   - `supabase functions deploy call-notify`
4. **Secrets** (Dashboard → Edge Functions → Secrets, বা CLI):
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
   - `FCM_SERVICE_ACCOUNT` = Firebase service-account JSON (অ্যাপ বন্ধ থাকলে কল push-এর জন্য)
5. **Firebase/Android**: Firebase-এ Android অ্যাপ (package = capacitor.config-এর appId `com.sakhichat.app`) যোগ করে `google-services.json` → `android/app/`-এ রাখুন, তারপর `npx cap sync android`। মাইক/ক্যামেরা/নোটিফিকেশন permission আগেই আছে।
6. নতুন APK দুই ফোনে ইনস্টল করে পরীক্ষা: অডিও Receive, ভিডিও Receive, মাইক, ক্যামেরা বদল, Decline, ৩০ সেকেন্ডে Missed, Busy, অ্যাপ বন্ধ অবস্থায় push, দুর্বল নেট।

সীমা: অ্যাপ সম্পূর্ণ বন্ধ থাকলে পুরো-স্ক্রিন লক-স্ক্রিন রিং (WhatsApp-এর মতো) এই ওয়েব/Capacitor সমাধানে হবে না — high-priority push আসবে, চাপলে Receive/Decline স্ক্রিন খুলবে। সত্যিকারের লক-স্ক্রিন রিং চাইলে পরে নেটিভ CallKeep/Notifee প্লাগইন লাগবে। iOS কল push (PushKit/CallKit) ধরা হয়নি।
