-- Sakhi Chat: ব্লক করা ইউজারের মেসেজ আটকানো (গাইডের জানা সমস্যা)
-- schema.sql চালানোর পরে Supabase SQL Editor-এ এই ফাইলটা চালান।
-- এখনো আসল Supabase-এ চালিয়ে পরীক্ষা করা হয়নি।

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

drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_member(conversation_id)
    and not public.blocked_in_conversation(conversation_id)
  );
