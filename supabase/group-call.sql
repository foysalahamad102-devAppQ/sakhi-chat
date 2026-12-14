-- Sakhi Messenger ধাপ-১: গ্রুপ কল (additive, আগের calls টেবিল অক্ষত)
create table if not exists public.sakhi_group_calls (
  id          uuid primary key default gen_random_uuid(),
  host_id     uuid not null references auth.users(id) on delete cascade,
  host_name   text,
  call_type   text not null check (call_type in ('audio','video')),
  title       text,
  status      text not null default 'active' check (status in ('active','ended')),
  created_at  timestamptz not null default now(),
  ended_at    timestamptz
);

create table if not exists public.sakhi_group_call_members (
  call_id     uuid not null references public.sakhi_group_calls(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text,
  avatar      text,
  status      text not null default 'invited'
              check (status in ('invited','joined','declined','left','missed')),
  invited_at  timestamptz not null default now(),
  joined_at   timestamptz,
  primary key (call_id, user_id)
);
create index if not exists sgcm_user_idx on public.sakhi_group_call_members (user_id, invited_at desc);

-- নীতিতে ঘুরে-যাওয়া (recursion) এড়াতে security definer ফাংশন
create or replace function public.is_group_call_member(cid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.sakhi_group_call_members where call_id = cid and user_id = auth.uid())
$$;
create or replace function public.is_group_host(cid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.sakhi_group_calls where id = cid and host_id = auth.uid())
$$;

-- কল ছাড়া: নিজের অবস্থা 'left'; শেষ জন ছাড়লে কল 'ended'
create or replace function public.leave_group_call(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.sakhi_group_call_members set status = 'left'
   where call_id = cid and user_id = auth.uid() and status = 'joined';
  if not exists (select 1 from public.sakhi_group_call_members where call_id = cid and status = 'joined') then
    update public.sakhi_group_calls set status = 'ended', ended_at = now() where id = cid and status = 'active';
  end if;
end $$;
revoke all on function public.leave_group_call(uuid) from public;
grant execute on function public.leave_group_call(uuid) to authenticated;

alter table public.sakhi_group_calls        enable row level security;
alter table public.sakhi_group_call_members enable row level security;

drop policy if exists "sgc_select" on public.sakhi_group_calls;
create policy "sgc_select" on public.sakhi_group_calls
  for select using (host_id = auth.uid() or public.is_group_call_member(id));
drop policy if exists "sgc_insert" on public.sakhi_group_calls;
create policy "sgc_insert" on public.sakhi_group_calls
  for insert with check (host_id = auth.uid());
drop policy if exists "sgc_update" on public.sakhi_group_calls;
create policy "sgc_update" on public.sakhi_group_calls
  for update using (host_id = auth.uid()) with check (host_id = auth.uid());

drop policy if exists "sgcm_select" on public.sakhi_group_call_members;
create policy "sgcm_select" on public.sakhi_group_call_members
  for select using (user_id = auth.uid() or public.is_group_call_member(call_id));
drop policy if exists "sgcm_insert" on public.sakhi_group_call_members;
create policy "sgcm_insert" on public.sakhi_group_call_members
  for insert with check (public.is_group_host(call_id));
drop policy if exists "sgcm_update" on public.sakhi_group_call_members;
create policy "sgcm_update" on public.sakhi_group_call_members
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='sakhi_group_calls') then
    alter publication supabase_realtime add table public.sakhi_group_calls;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='sakhi_group_call_members') then
    alter publication supabase_realtime add table public.sakhi_group_call_members;
  end if;
end $$;
