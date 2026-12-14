# Sakhi Messenger প্ল্যান — অবস্থা

- ধাপ ০ অডিট: `scripts/audit.sh` যোগ হয়েছে, চালানো হয়েছে (কিওয়ার্ড-ভিত্তিক, কিছু ভুল-পজিটিভ থাকতে পারে)।
- ধাপ ১ কল: আগের কল ফিক্স অক্ষত। নতুন: গ্রুপ কল (`src/groupcall.js`, সর্বোচ্চ ৮ জন),
  স্ক্রিন শেয়ার বাটন (১-১ ভিডিও + গ্রুপ; Android WebView-তে চলবে না, ওয়েবে চলবে),
  কল হিস্ট্রি (`src/callhistory.js`, 👥/🕘 বাটন চ্যাট তালিকায়)।
- বাকি ধাপ (প্ল্যান অনুযায়ী, একে একে): ২ চ্যাট, ৩ মিডিয়া, ৪ সাজানো, ৫ অন্যান্য, ৬ APK/অটো আপডেট।

## লাইভ করতে যা লাগবে (parent/browser)
1. Supabase SQL Editor-এ `supabase/group-call.sql` চালানো (আগের `call-fix.sql`-এর পরে)।
2. Edge Function deploy: `livekit-token-group`, `group-call-notify` (+ `_shared/fcm.ts`)।
   Secrets আগেরগুলোই: LIVEKIT_URL/API_KEY/API_SECRET, FCM_SERVICE_ACCOUNT।
3. রেপোতে সোর্স তুলে Pages deploy + APK rebuild/release।
4. তিন ফোনে গ্রুপ কল, হিস্ট্রি, RLS (তৃতীয় অ্যাকাউন্ট) পরীক্ষা।
