-- Worthy support tickets: users send questions, suggestions or problem reports; the administrator reads and replies in /admin.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again. Needs supabase/admin.sql first.
-- Worthy stores no documents, so a ticket holds text and one optional https link (for example a Google Drive or OneDrive
-- screenshot link the user shares themselves). Tickets never contain vault data; the form tells users not to paste passwords.

create table if not exists public.worthy_tickets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  email       text not null,                                   -- so the administrator knows who to answer
  kind        text not null check (kind in ('question', 'suggestion', 'problem')),
  subject     text not null check (char_length(subject) between 3 and 120),
  body        text not null check (char_length(body) between 5 and 4000),
  link        text check (link is null or (char_length(link) <= 500 and link ~* '^https://[^\s]+$')),
  app_version text check (app_version is null or app_version ~ '^[0-9A-Za-z._-]{1,12}$'),
  status      text not null default 'open' check (status in ('open', 'answered', 'closed')),
  reply       text check (reply is null or char_length(reply) <= 4000),
  replied_at  timestamptz,
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists worthy_tickets_user_idx on public.worthy_tickets (user_id, created_at desc);
create index if not exists worthy_tickets_status_idx on public.worthy_tickets (status, created_at desc);
alter table public.worthy_tickets enable row level security;
revoke all on public.worthy_tickets from public, anon, authenticated;   -- everything goes through the functions below

insert into public.worthy_flags (key, label, description, enabled) values
  ('support', 'Support tickets', 'The Support item under More, where users send questions and suggestions.', true)
on conflict (key) do nothing;

-- Users: send a ticket (limits: 5 in 24 hours, 20 open at once)
create or replace function public.support_create(p_kind text, p_subject text, p_body text, p_link text default null, p_version text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid_ uuid := auth.uid(); id_ uuid; mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if uid_ is null or mail = '' then raise exception 'Sign in with Google to send a ticket' using errcode = '42501'; end if;
  if not coalesce((select enabled from public.worthy_flags where key = 'support'), false) then raise exception 'Support is not available right now' using errcode = '42501'; end if;
  if (select count(*) from public.worthy_tickets where user_id = uid_ and created_at > now() - interval '24 hours') >= 5 then raise exception 'You have sent 5 tickets today. Please try again tomorrow.' using errcode = '54000'; end if;
  if (select count(*) from public.worthy_tickets where user_id = uid_ and status <> 'closed') >= 20 then raise exception 'You have 20 open tickets. Please close some first.' using errcode = '54000'; end if;
  insert into public.worthy_tickets (user_id, email, kind, subject, body, link, app_version)
  values (uid_, mail, p_kind, btrim(p_subject), btrim(p_body), nullif(btrim(coalesce(p_link, '')), ''), nullif(btrim(coalesce(p_version, '')), ''))
  returning id into id_;
  return id_;
end $$;

-- Users: read their own tickets, close one
create or replace function public.support_my() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'subject', subject, 'body', body, 'link', link, 'status', status,
    'reply', reply, 'replied_at', replied_at, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
  from (select * from public.worthy_tickets where user_id = auth.uid() order by created_at desc limit 100) t
$$;

create or replace function public.support_close(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.worthy_tickets set status = 'closed', closed_at = now() where id = p_id and user_id = auth.uid() and status <> 'closed'
$$;

-- Administrator: list, reply, close, delete
create or replace function public.admin_tickets(p_status text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'counts', (select jsonb_build_object('open', count(*) filter (where status = 'open'), 'answered', count(*) filter (where status = 'answered'), 'closed', count(*) filter (where status = 'closed')) from public.worthy_tickets),
    'rows', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id' order by t.created_at desc), '[]'::jsonb)
             from (select * from public.worthy_tickets where p_status is null or status = p_status order by created_at desc limit 200) t));
end $$;

create or replace function public.admin_ticket_reply(p_id uuid, p_reply text, p_close boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.worthy_tickets set
    reply = case when btrim(coalesce(p_reply, '')) = '' then reply else btrim(p_reply) end,
    replied_at = case when btrim(coalesce(p_reply, '')) = '' then replied_at else now() end,
    status = case when p_close then 'closed' when btrim(coalesce(p_reply, '')) = '' then status else 'answered' end,
    closed_at = case when p_close then now() else closed_at end
  where id = p_id;
  if not found then raise exception 'unknown ticket' using errcode = '22023'; end if;
  insert into public.worthy_admin_log (who, action) values (auth.jwt() ->> 'email', 'ticket ' || p_id || case when p_close then ' closed' else ' replied' end);
end $$;

create or replace function public.admin_ticket_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.worthy_tickets where id = p_id;
  insert into public.worthy_admin_log (who, action) values (auth.jwt() ->> 'email', 'ticket ' || p_id || ' deleted');
end $$;

revoke all on function public.support_create(text, text, text, text, text), public.support_my(), public.support_close(uuid),
  public.admin_tickets(text), public.admin_ticket_reply(uuid, text, boolean), public.admin_ticket_delete(uuid) from public, anon;
grant execute on function public.support_create(text, text, text, text, text), public.support_my(), public.support_close(uuid),
  public.admin_tickets(text), public.admin_ticket_reply(uuid, text, boolean), public.admin_ticket_delete(uuid) to authenticated;
