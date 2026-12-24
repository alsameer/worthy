# Support tickets: setup

1. In Supabase, open SQL Editor, New query, paste `supabase/support.sql`, Run. It is safe to run again. It needs `supabase/admin.sql` to have been run first.
2. Users with Google sync see **More, then Support** (controlled by the `support` flag under /admin, Feature flags).
3. You read and answer tickets under **/admin, Support**. Replies appear inside the app for the user. No email is sent.

Notes
- Tickets hold text and one optional https link. Worthy stores no files.
- Limits: 5 tickets per user per 24 hours, 20 open at once. Users can mark their own tickets done.
- Tickets carry the user's Google email so you can tell who is asking. Delete tickets in /admin when no longer needed.
