-- Sakhi Chat: Supabase schema
-- Supabase Dashboard > SQL Editor-এ পুরোটা পেস্ট করে Run করুন।

create extension if not exists pgcrypto;

-- ========== Tables ==========
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text,
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('text','image','video','audio','voice')),
  body text check (char_length(body) <= 4000),
  media_path text,
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_idx on public.messages (conversation_id, created_at);

create table if not exists public.reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) <= 8),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.blocks (
  blocker_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  primary key (blocker_id, blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reported_id uuid not null references public.profiles(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now()
);

-- ========== Helper functions (RLS recursion এড়াতে security definer) ==========
create or replace function public.is_member(cid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = cid and user_id = auth.uid()
  );
$$;

create or replace function public.shares_conversation(uid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1
    from public.conversation_members a
    join public.conversation_members b on a.conversation_id = b.conversation_id
    where a.user_id = auth.uid() and b.user_id = uid
  );
$$;

-- ইউজারনেম দিয়ে ১-ঠু-১ চ্যাট শুরু (আগে থাকলে সেটাই ফেরত দেয়)
create or replace function public.start_direct_chat(other_username text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  other uuid;
  cid uuid;
begin
  select id into other from public.profiles where username = lower(trim(other_username));
  if other is null then raise exception 'ইউজার পাওয়া যায়নি'; end if;
  if other = auth.uid() then raise exception 'নিজের সাথে চ্যাট করা যায় না'; end if;
  if exists (select 1 from public.blocks where blocker_id = other and blocked_id = auth.uid()) then
    raise exception 'ইউজার পাওয়া যায়নি';
  end if;

  select a.conversation_id into cid
  from public.conversation_members a
  join public.conversation_members b on a.conversation_id = b.conversation_id
  where a.user_id = auth.uid() and b.user_id = other
    and (select count(*) from public.conversation_members m where m.conversation_id = a.conversation_id) = 2
  limit 1;

  if cid is null then
    insert into public.conversations default values returning id into cid;
    insert into public.conversation_members (conversation_id, user_id)
      values (cid, auth.uid()), (cid, other);
  end if;
  return cid;
end $$;

-- ========== Row Level Security ==========
alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.reactions enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;

-- profiles: নিজেরটা ও যাদের সাথে চ্যাট আছে তাদেরটা দেখা যাবে (কেউ ইউজার লিস্ট ঘাঁটতে পারবে না)
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_conversation(id));
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated
  with check (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists conv_select on public.conversations;
create policy conv_select on public.conversations for select to authenticated
  using (public.is_member(id));

drop policy if exists members_select on public.conversation_members;
create policy members_select on public.conversation_members for select to authenticated
  using (public.is_member(conversation_id));

drop policy if exists msg_select on public.messages;
create policy msg_select on public.messages for select to authenticated
  using (public.is_member(conversation_id));
drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));
drop policy if exists msg_delete on public.messages;
create policy msg_delete on public.messages for delete to authenticated
  using (sender_id = auth.uid());

drop policy if exists react_select on public.reactions;
create policy react_select on public.reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.is_member(m.conversation_id)));
drop policy if exists react_insert on public.reactions;
create policy react_insert on public.reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.is_member(m.conversation_id)));
drop policy if exists react_update on public.reactions;
create policy react_update on public.reactions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists react_delete on public.reactions;
create policy react_delete on public.reactions for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists blocks_all on public.blocks;
create policy blocks_all on public.blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());

-- ========== Storage (ছবি/ভিডিও/অডিও, প্রাইভেট বাকেট) ==========
-- ফাইল পাথ: <conversation_id>/<random>.<ext>
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 52428800)  -- ৫০MB (ফ্রি টিয়ারের সীমার মধ্যে)
on conflict (id) do nothing;

drop policy if exists media_read on storage.objects;
create policy media_read on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_member(((storage.foldername(name))[1])::uuid));

drop policy if exists media_insert on storage.objects;
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_member(((storage.foldername(name))[1])::uuid));

-- ========== Realtime ==========
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.reactions;
