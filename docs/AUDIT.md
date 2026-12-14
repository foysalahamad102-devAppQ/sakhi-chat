# Sakhi Chat audit (v0.5.2)

## Baseline build
(agent: fill in result of `npm run build`)

## A. What exists
- Auth + profiles (username check ^[a-z0-9_]{3,20}$).
- 1-to-1 chat only: conversations, conversation_members, messages
  (kinds: text, image, video, audio, voice), reactions, blocks, reports.
- start_direct_chat(other_username) RPC (assumes exactly 2 members).
- Private storage bucket 'media' (50 MB, signed URLs, 3600 s).
- Realtime on messages and reactions.
- 1-to-1 calls and group calls (separate tables: sakhi_group_calls,
  sakhi_group_call_members). Group CALLS are not group CHAT.

## B. Gaps found (verified in source)
1. No group messaging. conversations has no name/avatar/type/role;
   start_direct_chat counts members == 2.
2. messages has NO UPDATE policy -> editing is impossible.
   No columns for: reply, forward, edit, soft delete, pin,
   delivered/seen, media metadata.
3. messages kind constraint has no 'file' (documents/PDF) or 'system'.
4. main.js loadMessages() uses .limit(300) ascending: no cursor
   pagination; conversations are permanently capped at 300 messages.
5. Realtime DELETE listener in main.js has no conversation filter
   (receives DELETE events for every conversation the user can see).
6. Block enforcement exists only in fix-block-messages.sql (msg_insert).
   TESTING.md states it was NOT yet run on the live database.
   Not enforced on: media upload (storage insert), reactions.
7. Storage: no DELETE policy -> deleted messages leave orphan files.
8. msg_delete policy = hard delete by sender (no tombstone, no storage
   cleanup).
9. No server-side timestamp enforcement (client may send created_at).
10. No rate limiting on messages.
11. No delivered/seen/typing/presence/last-seen implementation.
12. No archive/mute/pin/unread state on conversations; chat list sorted
    by creation, not latest activity.
13. No message search, no story system, no E2EE, no notification
    preferences, no account deletion/session management.
14. scripts/audit.sh is keyword-based: "[exists]" means a keyword was
    found, NOT that the feature works.

## C. Not yet verified on a real project
- Which SQL files were actually executed on the live Supabase project.
- RLS behaviour with an unauthorised third account.
- Whether calls, push and group calls work on real devices.

## Still to audit
The author of this file read schema.sql, group-call.sql,
fix-block-messages.sql, package.json and the message/realtime parts of
main.js. The following were NOT reviewed. The agent must read them and
write findings (security problems first) under a heading
"## D. Additional findings":

1. supabase/calls.sql and call-fix.sql  - RLS for calls, busy state.
2. supabase/push.sql                      - push subscription ownership
                                            (can user A read/replace
                                            user B's token?).
3. supabase/admin.sql + src/cms.js        - how admin is authenticated;
                                            is any admin action possible
                                            from a normal user?
4. supabase/functions/*                   - are secrets read only from
                                            env vars? Is the caller's JWT
                                            verified? Any service_role key
                                            reachable from the browser?
5. src/main.js sections not covered:
   auth/profile (lines ~60-330), media upload/voice recording
   (~480-600), and any innerHTML use -> look for XSS (message body,
   display_name, usernames must be escaped).
6. src/calls.js + src/groupcall.js        - call flow, cleanup of
                                            listeners/subscriptions.
7. public/sw.js, manifest, capacitor.config.json, ANDROID.md,
   .github/workflows/build-apk.yml        - PWA/Android build sanity.
8. .env.example and .gitignore            - confirm no real keys are
                                            committed.

Format for each finding:
  [HIGH|MEDIUM|LOW] file:line - what is wrong - suggested fix.
Do NOT fix anything in Stage 1; only report.
