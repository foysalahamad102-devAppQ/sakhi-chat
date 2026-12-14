-- =====================================================================
-- Sakhi Chat migration 001: messaging core (additive, repeatable)
-- Run AFTER schema.sql, calls.sql, call-fix.sql, group-call.sql,
-- push.sql, admin.sql. Supersedes fix-block-messages.sql.
-- =====================================================================

-- ---------- 0. block helper (same as fix-block-messages.sql) ----------
create or replace function public.blocked_in_conversation(cid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1
    from public.conversation_members cm
    join public.blocks b
      on b.blocker_id = cm.user_id
     and b.blocked_id = auth.uid()
    where cm.conversation_id = cid
      and cm.user_id <> auth.uid()
  );
$$;

-- ---------- 1. messages: new columns ----------
alter table public.messages
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null,
  add column if not exists forwarded boolean not null default false,
  add column if not exists client_id text,
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz,
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by uuid references public.profiles(id) on delete set null,
  add column if not exists purged_media_path text,
  add column if not exists media_name text,
  add column if not exists media_size bigint,
  add column if not exists media_mime text,
  add column if not exists media_duration_ms integer,
  add column if not exists waveform smallint[];

do $$
begin
  alter table public.messages drop constraint if exists messages_kind_check;
  alter table public.messages add constraint messages_kind_check
    check (kind in ('text','image','video','audio','voice','file','system'));

  alter table public.messages drop constraint if exists messages_client_id_len;
  alter table public.messages add constraint messages_client_id_len
    check (client_id is null or char_length(client_id) <= 64);

  alter table public.messages drop constraint if exists messages_media_size_chk;
  alter table public.messages add constraint messages_media_size_chk
    check (media_size is null or (media_size >= 0 and media_size <= 52428800));
end $$;

create index if not exists messages_conv_cursor_idx
  on public.messages (conversation_id, created_at desc, id desc);
create unique index if not exists messages_client_dedupe_idx
  on public.messages (sender_id, client_id) where client_id is not null;
create index if not exists messages_sender_rate_idx
  on public.messages (sender_id, created_at desc);
create index if not exists messages_pinned_idx
  on public.messages (conversation_id, pinned_at desc) where pinned_at is not null;
create index if not exists messages_reply_idx
  on public.messages (reply_to_id) where reply_to_id is not null;

-- ---------- 2. conversations: last activity ----------
alter table public.conversations
  add column if not exists last_message_at timestamptz;

update public.conversations c
   set last_message_at = coalesce(
         (select max(m.created_at) from public.messages m where m.conversation_id = c.id),
         c.created_at)
 where c.last_message_at is null;

alter table public.conversations alter column last_message_at set default now();
create index if not exists conversations_last_msg_idx
  on public.conversations (last_message_at desc);

-- ---------- 3. conversation_members: per-user state ----------
-- NOTE: existing rows get "now()" for last_read/last_delivered, which means
-- all old messages count as already read (no fake unread flood).
alter table public.conversation_members
  add column if not exists joined_at timestamptz not null default now(),
  add column if not exists last_read_at timestamptz not null default now(),
  add column if not exists last_delivered_at timestamptz not null default now(),
  add column if not exists cleared_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists muted_until timestamptz,
  add column if not exists pinned_at timestamptz,
  add column if not exists marked_unread boolean not null default false;

create index if not exists members_user_idx
  on public.conversation_members (user_id, conversation_id);

-- ---------- 4. new tables ----------
create table if not exists public.message_hidden (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  show_last_seen boolean not null default true,
  show_online boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

-- ---------- 5. helper functions ----------
create or replace function public.shows_last_seen(uid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce((select show_last_seen from public.user_settings where user_id = uid), true)
$$;

-- ---------- 6. triggers on messages ----------
create or replace function public.messages_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare recent int;
begin
  if new.reply_to_id is not null and not exists (
       select 1 from public.messages
        where id = new.reply_to_id and conversation_id = new.conversation_id) then
    raise exception 'invalid reply target';
  end if;

  select count(*) into recent from public.messages
   where sender_id = new.sender_id and created_at > now() - interval '10 seconds';
  if recent >= 20 then
    raise exception 'rate limit: too many messages' using errcode = '54000';
  end if;

  new.created_at := now();   -- server-side timestamp only
  return new;
end $$;

drop trigger if exists trg_messages_before_insert on public.messages;
create trigger trg_messages_before_insert
  before insert on public.messages
  for each row execute function public.messages_before_insert();

create or replace function public.messages_after_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.conversations set last_message_at = new.created_at
   where id = new.conversation_id;

  -- sender has obviously read/received everything up to own message
  update public.conversation_members
     set last_read_at = new.created_at, last_delivered_at = new.created_at,
         marked_unread = false
   where conversation_id = new.conversation_id and user_id = new.sender_id;

  -- a new message brings an archived conversation back to the inbox
  update public.conversation_members
     set archived_at = null
   where conversation_id = new.conversation_id
     and user_id <> new.sender_id and archived_at is not null;
  return new;
end $$;

drop trigger if exists trg_messages_after_insert on public.messages;
create trigger trg_messages_after_insert
  after insert on public.messages
  for each row execute function public.messages_after_insert();

-- ---------- 7. RPC functions (the ONLY way to edit/unsend/pin) ----------
create or replace function public.edit_message(mid uuid, new_body text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.messages;
begin
  select * into m from public.messages where id = mid;
  if not found or m.sender_id <> auth.uid() then raise exception 'not allowed'; end if;
  if not public.is_member(m.conversation_id) then raise exception 'not allowed'; end if;
  if m.deleted_at is not null then raise exception 'message deleted'; end if;
  if m.kind <> 'text' then raise exception 'only text messages can be edited'; end if;
  new_body := trim(new_body);
  if new_body is null or char_length(new_body) = 0 or char_length(new_body) > 4000 then
    raise exception 'invalid body';
  end if;
  update public.messages set body = new_body, edited_at = now() where id = mid;
end $$;

-- returns the storage path the CLIENT must now remove from the 'media' bucket
create or replace function public.unsend_message(mid uuid)
returns text language plpgsql security definer set search_path = public as $$
declare m public.messages;
begin
  select * into m from public.messages where id = mid;
  if not found or m.sender_id <> auth.uid() then raise exception 'not allowed'; end if;
  if m.deleted_at is not null then return m.purged_media_path; end if;
  update public.messages
     set deleted_at = now(), body = null,
         purged_media_path = media_path, media_path = null,
         pinned_at = null, pinned_by = null,
         media_name = null, waveform = null
   where id = mid;
  delete from public.reactions where message_id = mid;
  return m.media_path;
end $$;

create or replace function public.pin_message(mid uuid, pin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare m public.messages;
begin
  select * into m from public.messages where id = mid;
  if not found or not public.is_member(m.conversation_id) then raise exception 'not allowed'; end if;
  if m.deleted_at is not null then raise exception 'message deleted'; end if;
  if pin then
    update public.messages set pinned_at = now(), pinned_by = auth.uid() where id = mid;
  else
    update public.messages set pinned_at = null, pinned_by = null where id = mid;
  end if;
end $$;

create or replace function public.mark_conversation_read(cid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.conversation_members
     set last_read_at = now(),
         last_delivered_at = now(),
         marked_unread = false
   where conversation_id = cid and user_id = auth.uid();
end $$;

-- call when the app opens / reconnects: marks everything as delivered
create or replace function public.mark_all_delivered()
returns void language sql security definer set search_path = public as $$
  update public.conversation_members set last_delivered_at = now()
   where user_id = auth.uid();
$$;

-- prefs jsonb keys (all optional):
--   archived (bool), muted_until (timestamptz text or null), pinned (bool),
--   marked_unread (bool), clear (bool = delete chat from my inbox)
create or replace function public.set_conversation_prefs(cid uuid, prefs jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(cid) then raise exception 'not a member'; end if;
  update public.conversation_members cm set
    archived_at = case when prefs ? 'archived'
                       then (case when (prefs->>'archived')::boolean then now() else null end)
                       else cm.archived_at end,
    muted_until = case when prefs ? 'muted_until'
                       then nullif(prefs->>'muted_until','')::timestamptz
                       else cm.muted_until end,
    pinned_at = case when prefs ? 'pinned'
                     then (case when (prefs->>'pinned')::boolean then now() else null end)
                     else cm.pinned_at end,
    marked_unread = case when prefs ? 'marked_unread'
                         then (prefs->>'marked_unread')::boolean
                         else cm.marked_unread end,
    cleared_at = case when coalesce((prefs->>'clear')::boolean, false)
                      then now() else cm.cleared_at end
  where cm.conversation_id = cid and cm.user_id = auth.uid();
end $$;

create or replace function public.touch_presence()
returns void language sql security definer set search_path = public as $$
  insert into public.user_presence (user_id, last_seen_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at;
$$;

-- cursor pagination: pass the oldest (created_at, id) you already have
create or replace function public.fetch_messages(
  cid uuid,
  before_ts timestamptz default null,
  before_id uuid default null,
  lim int default 50)
returns setof public.messages
language sql stable set search_path = public as $$
  select m.*
    from public.messages m
   where m.conversation_id = cid
     and (before_ts is null
          or (m.created_at, m.id) < (before_ts,
               coalesce(before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
     and m.created_at > coalesce(
           (select cm.cleared_at from public.conversation_members cm
             where cm.conversation_id = cid and cm.user_id = auth.uid()),
           '-infinity'::timestamptz)
     and not exists (select 1 from public.message_hidden h
                      where h.message_id = m.id and h.user_id = auth.uid())
   order by m.created_at desc, m.id desc
   limit least(greatest(lim, 1), 100);
$$;

create or replace function public.get_inbox()
returns table (
  conversation_id uuid,
  other_user_id uuid,
  last_message_id uuid,
  last_kind text,
  last_body text,
  last_sender_id uuid,
  last_deleted boolean,
  last_at timestamptz,
  unread_count bigint,
  archived boolean,
  muted_until timestamptz,
  pinned_at timestamptz,
  marked_unread boolean,
  other_last_read_at timestamptz,
  other_last_delivered_at timestamptz)
language sql stable set search_path = public as $$
  select cm.conversation_id,
         (select o.user_id from public.conversation_members o
           where o.conversation_id = cm.conversation_id and o.user_id <> cm.user_id
           limit 1),
         lm.id, lm.kind, lm.body, lm.sender_id, (lm.deleted_at is not null),
         coalesce(lm.created_at, c.created_at),
         (select count(*) from public.messages m
           where m.conversation_id = cm.conversation_id
             and m.sender_id <> cm.user_id
             and m.deleted_at is null
             and m.created_at > cm.last_read_at
             and m.created_at > coalesce(cm.cleared_at, '-infinity'::timestamptz)
             and not exists (select 1 from public.message_hidden h
                              where h.message_id = m.id and h.user_id = cm.user_id)),
         (cm.archived_at is not null), cm.muted_until, cm.pinned_at, cm.marked_unread,
         ol.last_read_at, ol.last_delivered_at
    from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id
    left join lateral (
      select m.* from public.messages m
       where m.conversation_id = cm.conversation_id
         and (cm.cleared_at is null or m.created_at > cm.cleared_at)
         and not exists (select 1 from public.message_hidden h
                          where h.message_id = m.id and h.user_id = cm.user_id)
       order by m.created_at desc, m.id desc limit 1) lm on true
    left join lateral (
      select o.last_read_at, o.last_delivered_at from public.conversation_members o
       where o.conversation_id = cm.conversation_id and o.user_id <> cm.user_id
       limit 1) ol on true
   where cm.user_id = auth.uid()
     and (cm.cleared_at is null or lm.id is not null)
   order by (cm.pinned_at is not null) desc,
            cm.pinned_at desc nulls last,
            coalesce(lm.created_at, c.created_at) desc;
$$;

-- function permissions
do $$
declare f text;
begin
  foreach f in array array[
    'edit_message(uuid,text)', 'unsend_message(uuid)', 'pin_message(uuid,boolean)',
    'mark_conversation_read(uuid)', 'mark_all_delivered()',
    'set_conversation_prefs(uuid,jsonb)', 'touch_presence()',
    'fetch_messages(uuid,timestamptz,uuid,int)', 'get_inbox()',
    'shows_last_seen(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ---------- 8. Row Level Security ----------
alter table public.message_hidden enable row level security;
alter table public.user_settings  enable row level security;
alter table public.user_presence  enable row level security;

-- messages: clients may NOT update rows directly (edit/unsend/pin = RPC only)
revoke update on public.messages from authenticated, anon;

drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_member(conversation_id)
    and not public.blocked_in_conversation(conversation_id)
    and deleted_at is null and edited_at is null
    and pinned_at is null and pinned_by is null
    and purged_media_path is null
  );
-- msg_select / msg_delete from schema.sql stay unchanged (see Known Limitation).

-- reactions: blocked users cannot react either
drop policy if exists react_insert on public.reactions;
create policy react_insert on public.reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.messages m
                 where m.id = message_id
                   and public.is_member(m.conversation_id)
                   and not public.blocked_in_conversation(m.conversation_id)
                   and m.deleted_at is null)
  );

-- delete for me
drop policy if exists hidden_select on public.message_hidden;
create policy hidden_select on public.message_hidden for select to authenticated
  using (user_id = auth.uid());
drop policy if exists hidden_insert on public.message_hidden;
create policy hidden_insert on public.message_hidden for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.messages m where m.id = message_id));
drop policy if exists hidden_delete on public.message_hidden;
create policy hidden_delete on public.message_hidden for delete to authenticated
  using (user_id = auth.uid());

-- privacy settings: own row only
drop policy if exists settings_all on public.user_settings;
create policy settings_all on public.user_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- last seen: visible to people who share a chat with you, if you allow it
drop policy if exists presence_select on public.user_presence;
create policy presence_select on public.user_presence for select to authenticated
  using (user_id = auth.uid()
         or (public.shares_conversation(user_id) and public.shows_last_seen(user_id)));
-- no insert/update policy on purpose: written only by touch_presence()

-- reports: sanity constraints (NOT VALID = only checks new rows)
do $$
begin
  alter table public.reports drop constraint if exists reports_reason_len;
  alter table public.reports add constraint reports_reason_len
    check (reason is null or char_length(reason) <= 1000) not valid;
  alter table public.reports drop constraint if exists reports_not_self;
  alter table public.reports add constraint reports_not_self
    check (reporter_id <> reported_id) not valid;
end $$;

-- ---------- 9. Storage policies (private bucket 'media') ----------
-- path format stays: <conversation_id>/<random>.<ext>
drop policy if exists media_insert on storage.objects;
create policy media_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and public.is_member(((storage.foldername(name))[1])::uuid)
    and not public.blocked_in_conversation(((storage.foldername(name))[1])::uuid)
  );

-- sender may delete the file that belongs to their own (unsent/deleted) message
drop policy if exists media_delete on storage.objects;
create policy media_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'media'
    and exists (
      select 1 from public.messages m
       where m.sender_id = auth.uid()
         and m.conversation_id = ((storage.foldername(name))[1])::uuid
         and (m.media_path = name or m.purged_media_path = name)
    )
  );
-- media_read (member of the conversation) from schema.sql stays unchanged.

-- ---------- 10. Realtime ----------
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public'
                    and tablename = 'conversation_members') then
    alter publication supabase_realtime add table public.conversation_members;
  end if;
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public'
                    and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- ================= end of 001_messaging_core.sql =================
