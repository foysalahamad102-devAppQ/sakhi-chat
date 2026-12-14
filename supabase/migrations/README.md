# Sakhi Chat - SQL execution order

Run in Supabase Dashboard > SQL Editor, in this exact order.
Never assume an older file was already run on production: check first
(e.g. `select to_regclass('public.messages');`).

1. supabase/schema.sql
2. supabase/calls.sql
3. supabase/call-fix.sql
4. supabase/group-call.sql
5. supabase/push.sql
6. supabase/admin.sql
7. supabase/fix-block-messages.sql   (optional, superseded by 001)
8. supabase/migrations/001_messaging_core.sql   <-- NEW

All files are additive and can be re-run safely.
Future migrations: 002_..., 003_... in numeric order.

Before running on production: Supabase Dashboard > Database > Backups
(or export the project) and keep a copy.
