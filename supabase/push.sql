-- পুশ নোটিফিকেশনের জন্য (schema.sql ও calls.sql চালানোর পরে)

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- ইউজার শুধু নিজেরটা দেখতে ও মুছতে পারবে। লেখা হবে নিচের ফাংশন দিয়ে।
drop policy if exists push_select on public.push_subscriptions;
create policy push_select on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
drop policy if exists push_delete on public.push_subscriptions;
create policy push_delete on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

-- একই ব্রাউজারে অন্য অ্যাকাউন্টে লগইন করলে সাবস্ক্রিপশন নতুন ইউজারের নামে সরে আসে
create or replace function public.register_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth;
end $$;

-- ===== ওয়েবহুক ট্রিগার (নিচের দুটি ট্রিগার আলাদাভাবে, মান বসিয়ে চালান) =====
-- YOUR_PROJECT_REF ও YOUR_WEBHOOK_SECRET বদলান। একই সিক্রেট
-- `supabase secrets set WEBHOOK_SECRET=...` দিয়ে ফাংশনেও দিতে হবে।
--
-- drop trigger if exists push_on_message on public.messages;
-- create trigger push_on_message after insert on public.messages
--   for each row execute function supabase_functions.http_request(
--     'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-push', 'POST',
--     '{"Content-Type":"application/json","x-webhook-secret":"YOUR_WEBHOOK_SECRET"}', '{}', '5000');
--
-- drop trigger if exists push_on_call on public.calls;
-- create trigger push_on_call after insert on public.calls
--   for each row execute function supabase_functions.http_request(
--     'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-push', 'POST',
--     '{"Content-Type":"application/json","x-webhook-secret":"YOUR_WEBHOOK_SECRET"}', '{}', '5000');
