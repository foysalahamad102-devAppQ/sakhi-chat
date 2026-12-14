-- কল ফিচারের জন্য (schema.sql চালানোর পরে এটা চালান)

create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  caller_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('audio','video')),
  status text not null default 'ringing' check (status in ('ringing','accepted','declined','ended','missed')),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists calls_conv_idx on public.calls (conversation_id, created_at desc);

alter table public.calls enable row level security;

drop policy if exists calls_select on public.calls;
create policy calls_select on public.calls for select to authenticated
  using (public.is_member(conversation_id));

-- ব্লক করা ইউজার কল করতে পারবে না
drop policy if exists calls_insert on public.calls;
create policy calls_insert on public.calls for insert to authenticated
  with check (
    caller_id = auth.uid()
    and public.is_member(conversation_id)
    and not exists (
      select 1 from public.blocks b
      join public.conversation_members m on m.user_id = b.blocker_id
      where m.conversation_id = calls.conversation_id and b.blocked_id = auth.uid()
    )
  );

drop policy if exists calls_update on public.calls;
create policy calls_update on public.calls for update to authenticated
  using (public.is_member(conversation_id)) with check (public.is_member(conversation_id));

alter publication supabase_realtime add table public.calls;
