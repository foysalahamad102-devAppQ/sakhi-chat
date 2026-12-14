-- Sakhi call fix (additive): আগের calls টেবিলই থাকল, নতুন sakhi_calls বানানো হয়নি।
-- Supabase SQL Editor-এ একবার চালান। দুবার চালালেও সমস্যা নেই।

alter table public.calls add column if not exists answered_at timestamptz;

-- status-এ 'busy' যোগ (আগের check বদলে নতুনটা; কোনো ডেটা মোছে না)
alter table public.calls drop constraint if exists calls_status_check;
alter table public.calls add constraint calls_status_check
  check (status in ('ringing','accepted','declined','ended','missed','busy'));

create index if not exists calls_status_idx on public.calls (status, created_at desc);
create index if not exists calls_caller_idx on public.calls (caller_id, created_at desc);

-- Android FCM push token (ওয়েব push-এর push_subscriptions আগের মতোই)
create table if not exists public.sakhi_device_tokens (
  token      text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  platform   text default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists sakhi_device_tokens_user_idx on public.sakhi_device_tokens (user_id);
alter table public.sakhi_device_tokens enable row level security;
drop policy if exists "sakhi_tokens_own" on public.sakhi_device_tokens;
create policy "sakhi_tokens_own" on public.sakhi_device_tokens
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Realtime (আগে থেকে থাকলে আবার যোগ হবে না)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calls'
  ) then
    alter publication supabase_realtime add table public.calls;
  end if;
end $$;
