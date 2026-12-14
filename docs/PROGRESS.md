# Sakhi Messenger upgrade - progress

Status labels: WORKING (tested) | PARTIAL (coded, not fully tested) |
BLOCKED (needs external config) | NOT IMPLEMENTED

| Stage | Scope                                   | Status          |
|-------|-----------------------------------------|-----------------|
| 1     | Audit + backup                          | in progress     |
| 2     | DB + security migration (001)           | NOT IMPLEMENTED |
| 3     | Core messaging (reply/edit/unsend/pagination/typing/presence/status) | NOT IMPLEMENTED |
| 4     | Group messaging                         | NOT IMPLEMENTED |
| 5     | Inbox + search                          | NOT IMPLEMENTED |
| 6     | Media + notifications                   | NOT IMPLEMENTED |
| 7     | Calling improvements                    | NOT IMPLEMENTED |
| 8     | Stories                                 | NOT IMPLEMENTED |
| 9     | UI/UX                                   | NOT IMPLEMENTED |
| 10    | Android integration + testing           | NOT IMPLEMENTED |
| later | End-to-end encryption (separate project, needs audited protocol and multi-device design) | NOT IMPLEMENTED |

Rule: never mark WORKING unless tested on a real Supabase project
with at least 3 accounts.
