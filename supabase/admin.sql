-- supabase/admin.sql
-- Supabase Dashboard > SQL Editor এ পুরোটা পেস্ট করে Run করুন। বারবার চালালেও সমস্যা নেই।

-- ১) অ্যাডমিনদের তালিকা। ক্লায়েন্ট থেকে কেউ এখানে লিখতে পারে না, শুধু SQL Editor থেকে যোগ হয়।
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;
drop policy if exists "admins: read own" on public.admins;
create policy "admins: read own" on public.admins for select to authenticated using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ২) অ্যাপের জায়গায় জায়গায় বসানো লেখা, ছবি ও নোটিশ
create table if not exists public.site_blocks (
  id uuid primary key default gen_random_uuid(),
  slot text not null check (char_length(slot) between 1 and 40),
  kind text not null check (kind in ('text', 'image', 'notice')),
  title text check (char_length(title) <= 200),
  body text check (char_length(body) <= 4000),
  media_path text,
  blur int not null default 0 check (blur between 0 and 30),
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.site_blocks enable row level security;

drop policy if exists "site_blocks: read" on public.site_blocks;
create policy "site_blocks: read" on public.site_blocks for select to anon, authenticated
  using (active or public.is_admin());
drop policy if exists "site_blocks: admin insert" on public.site_blocks;
create policy "site_blocks: admin insert" on public.site_blocks for insert to authenticated with check (public.is_admin());
drop policy if exists "site_blocks: admin update" on public.site_blocks;
create policy "site_blocks: admin update" on public.site_blocks for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "site_blocks: admin delete" on public.site_blocks;
create policy "site_blocks: admin delete" on public.site_blocks for delete to authenticated using (public.is_admin());

-- ৩) ছবির বাকেট (লগইন স্ক্রিনেও দেখাতে হয়, তাই সবাই দেখতে পাবে; আপলোড/মোছা শুধু অ্যাডমিন)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-media', 'site-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

drop policy if exists "site-media: public read" on storage.objects;
create policy "site-media: public read" on storage.objects for select using (bucket_id = 'site-media');
drop policy if exists "site-media: admin insert" on storage.objects;
create policy "site-media: admin insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-media' and public.is_admin());
drop policy if exists "site-media: admin update" on storage.objects;
create policy "site-media: admin update" on storage.objects for update to authenticated
  using (bucket_id = 'site-media' and public.is_admin());
drop policy if exists "site-media: admin delete" on storage.objects;
create policy "site-media: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'site-media' and public.is_admin());

-- ৪) নিজেকে অ্যাডমিন বানান: আগে অ্যাপে সাইন-আপ করুন, তারপর নিচের লাইনে ইমেইল বদলে আলাদা করে Run করুন।
-- insert into public.admins (user_id) select id from auth.users where email = 'আপনার@ইমেইল.com' on conflict do nothing;
