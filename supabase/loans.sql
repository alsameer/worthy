-- Worthy friends and family loans: a shared ledger between two people, tagged by email.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again. Needs supabase/admin.sql first.
-- PRIVACY NOTE: unlike the rest of Worthy, a loan has to be readable by two people, and the friend may not have joined yet,
-- so these rows are NOT end-to-end encrypted. They are protected by row access rules (only the two people on a loan, through
-- the functions below; no direct table access). The administrator sees counts only. Emails sent never contain amounts.
-- Worthy stores no documents: the optional proof is an https link.

create table if not exists public.worthy_loans (
  id            uuid primary key default gen_random_uuid(),
  created_by    uuid references auth.users(id) on delete set null,   -- empty if the creator later deletes their account; the other person keeps the loan
  lender_email  text not null check (lender_email = lower(lender_email) and char_length(lender_email) <= 254),
  borrower_email text not null check (borrower_email = lower(borrower_email) and char_length(borrower_email) <= 254),
  creator_role  text not null check (creator_role in ('lender', 'borrower')),
  amount        numeric(14,2) not null check (amount > 0 and amount < 1e12),
  currency      text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  start_date    date not null,
  due_date      date,
  note          text check (note is null or char_length(note) <= 300),
  link          text check (link is null or (char_length(link) <= 500 and link ~* '^https://[^\s]+$')),
  status        text not null default 'open' check (status in ('open', 'settled', 'written_off')),
  written_off   numeric(14,2) not null default 0 check (written_off >= 0),
  disputed_by   text,                                   -- email of the person who disputed the loan itself
  dispute_note  text check (dispute_note is null or char_length(dispute_note) <= 300),
  hidden_from_other boolean not null default false,     -- the other person had blocked the creator
  last_remind_at timestamptz,                           -- last "ask for repayment"
  due_mail_for  date, due_mail_at timestamptz, due_mail_n int not null default 0,
  created_at    timestamptz not null default now(),
  closed_at     timestamptz,
  check (lender_email <> borrower_email)
);
create index if not exists worthy_loans_lender_idx on public.worthy_loans (lender_email);
create index if not exists worthy_loans_borrower_idx on public.worthy_loans (borrower_email);

create table if not exists public.worthy_loan_payments (
  id        uuid primary key default gen_random_uuid(),
  loan_id   uuid not null references public.worthy_loans(id) on delete cascade,
  amount    numeric(14,2) not null check (amount > 0),
  paid_on   date not null,
  note      text check (note is null or char_length(note) <= 200),
  by_email  text not null,
  disputed_by text, dispute_note text check (dispute_note is null or char_length(dispute_note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists worthy_loan_payments_idx on public.worthy_loan_payments (loan_id);

create table if not exists public.worthy_loan_plan (          -- instalments, planned by the borrower
  id       uuid primary key default gen_random_uuid(),
  loan_id  uuid not null references public.worthy_loans(id) on delete cascade,
  due_on   date not null,
  amount   numeric(14,2) not null check (amount > 0)
);
create index if not exists worthy_loan_plan_idx on public.worthy_loan_plan (loan_id, due_on);

create table if not exists public.worthy_loan_blocks (
  blocker_email text not null, blocked_email text not null, created_at timestamptz not null default now(),
  primary key (blocker_email, blocked_email)
);

create table if not exists public.worthy_loan_invites (       -- one row per (sender, friend) for people not on Worthy yet
  sender_email text not null, to_email text not null,
  token uuid not null default gen_random_uuid() unique,
  sent_count int not null default 1, last_sent_at timestamptz not null default now(),
  primary key (sender_email, to_email)
);

create table if not exists public.worthy_loan_outbox (        -- emails waiting for the loans-tick job; never holds amounts
  id bigserial primary key, kind text not null check (kind in ('new_loan', 'payment', 'dispute', 'writeoff', 'remind')),
  to_email text not null, from_email text not null, loan_id uuid, created_at timestamptz not null default now(), sent_at timestamptz
);
create index if not exists worthy_loan_outbox_idx on public.worthy_loan_outbox (sent_at) where sent_at is null;

alter table public.worthy_loans enable row level security; alter table public.worthy_loan_payments enable row level security;
alter table public.worthy_loan_plan enable row level security; alter table public.worthy_loan_blocks enable row level security;
alter table public.worthy_loan_invites enable row level security; alter table public.worthy_loan_outbox enable row level security;
revoke all on public.worthy_loans, public.worthy_loan_payments, public.worthy_loan_plan, public.worthy_loan_blocks,
  public.worthy_loan_invites, public.worthy_loan_outbox from public, anon, authenticated;     -- everything goes through the functions

insert into public.worthy_flags (key, label, description, enabled) values
  ('loans', 'Friends and family loans', 'Loans between friends and family, tagged by email (More, Friends and family loans).', false)
on conflict (key) do nothing;

-- helpers
create or replace function public.loans_me() returns text language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;
create or replace function public.loans_on() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.worthy_flags where key = 'loans'), false) $$;

create or replace function public.loan_paid(p_id uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0) from public.worthy_loan_payments where loan_id = p_id and disputed_by is null $$;

create or replace function public.loan_refresh(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans; bal numeric;
begin
  select * into l from public.worthy_loans where id = p_id; if not found then return; end if;
  bal := l.amount - public.loan_paid(p_id) - l.written_off;
  update public.worthy_loans set
    status = case when bal <= 0 then (case when l.written_off > 0 then 'written_off' else 'settled' end) else 'open' end,
    closed_at = case when bal <= 0 then coalesce(l.closed_at, now()) else null end
  where id = p_id;
end $$;

-- next unpaid instalment date (or the loan's due date when there is no plan)
create or replace function public.loan_next_due(p_id uuid) returns date language sql stable security definer set search_path = public as $$
  with l as (select amount, due_date, written_off from public.worthy_loans where id = p_id),
  cum as (select due_on, sum(amount) over (order by due_on, id) as c from public.worthy_loan_plan where loan_id = p_id)
  select coalesce((select due_on from cum, l where c > public.loan_paid(p_id) + l.written_off order by due_on limit 1),
                  (select due_date from l where not exists (select 1 from public.worthy_loan_plan where loan_id = p_id))) $$;

create or replace function public.loan_role(l public.worthy_loans) returns text language sql stable as $$
  select case when l.lender_email = public.loans_me() then 'lender' when l.borrower_email = public.loans_me() then 'borrower' else null end $$;

create or replace function public.loan_get(p_id uuid) returns public.worthy_loans language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans;
begin
  if auth.uid() is null or not public.loans_on() then raise exception 'Loans are not available right now' using errcode = '42501'; end if;
  select * into l from public.worthy_loans where id = p_id;
  if not found or public.loan_role(l) is null or (l.hidden_from_other and l.created_by <> auth.uid()) then raise exception 'Loan not found' using errcode = '22023'; end if;
  return l;
end $$;

create or replace function public.loan_joined(p_email text) returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (select 1 from auth.users where lower(email) = lower(p_email)) $$;

-- create a loan: p_role is what the caller is ('lender' gave the money, 'borrower' received it)
create or replace function public.loan_create(p_role text, p_email text, p_amount numeric, p_currency text, p_start date, p_due date default null, p_note text default null, p_link text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me text := public.loans_me(); other text := lower(btrim(coalesce(p_email, ''))); id_ uuid; hid boolean;
begin
  if auth.uid() is null or me = '' then raise exception 'Sign in with Google first' using errcode = '42501'; end if;
  if not public.loans_on() then raise exception 'Loans are not available right now' using errcode = '42501'; end if;
  if p_role not in ('lender', 'borrower') then raise exception 'Choose whether you lent or borrowed' using errcode = '22023'; end if;
  if other !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(other) > 254 then raise exception 'Enter a valid email address' using errcode = '22023'; end if;
  if other = me then raise exception 'You cannot record a loan with yourself' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22023'; end if;
  if p_due is not null and p_due < p_start then raise exception 'The due date cannot be before the loan date' using errcode = '22023'; end if;
  if (select count(*) from public.worthy_loans where created_by = auth.uid() and created_at > now() - interval '24 hours') >= 20 then raise exception 'You have added 20 loans today. Please try again tomorrow.' using errcode = '54000'; end if;
  if (select count(*) from public.worthy_loans where created_by = auth.uid()) >= 300 then raise exception 'You have reached the limit of 300 loans' using errcode = '54000'; end if;
  hid := exists (select 1 from public.worthy_loan_blocks where blocker_email = other and blocked_email = me);
  insert into public.worthy_loans (created_by, lender_email, borrower_email, creator_role, amount, currency, start_date, due_date, note, link, hidden_from_other)
  values (auth.uid(), case when p_role = 'lender' then me else other end, case when p_role = 'lender' then other else me end, p_role,
          round(p_amount, 2), upper(coalesce(p_currency, 'INR')), p_start, p_due, nullif(btrim(coalesce(p_note, '')), ''), nullif(btrim(coalesce(p_link, '')), ''), hid)
  returning id into id_;
  if not hid then
    insert into public.worthy_loan_outbox (kind, to_email, from_email, loan_id) values ('new_loan', other, me, id_);
    if not public.loan_joined(other) then insert into public.worthy_loan_invites (sender_email, to_email) values (me, other) on conflict do nothing; end if;
  end if;
  return id_;
end $$;

-- everything the caller is part of, in one call
create or replace function public.loan_list() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me text := public.loans_me();
begin
  if auth.uid() is null or me = '' or not public.loans_on() then raise exception 'Loans are not available right now' using errcode = '42501'; end if;
  return jsonb_build_object('me', me, 'loans', coalesce((select jsonb_agg(x order by (x ->> 'created_at') desc) from (
    select jsonb_build_object(
      'id', l.id, 'role', public.loan_role(l), 'other', case when l.lender_email = me then l.borrower_email else l.lender_email end,
      'other_joined', public.loan_joined(case when l.lender_email = me then l.borrower_email else l.lender_email end),
      'mine', l.created_by = auth.uid(), 'shared', not l.hidden_from_other, 'amount', l.amount, 'currency', l.currency, 'start_date', l.start_date, 'due_date', l.due_date,
      'note', l.note, 'link', l.link, 'status', l.status, 'written_off', l.written_off, 'paid', public.loan_paid(l.id),
      'balance', l.amount - public.loan_paid(l.id) - l.written_off, 'disputed_by', l.disputed_by, 'dispute_note', l.dispute_note,
      'next_due', case when l.status = 'open' then public.loan_next_due(l.id) end, 'last_remind_at', l.last_remind_at, 'created_at', l.created_at,
      'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'note', p.note, 'by', p.by_email, 'disputed_by', p.disputed_by, 'dispute_note', p.dispute_note) order by p.paid_on, p.created_at) from public.worthy_loan_payments p where p.loan_id = l.id), '[]'::jsonb),
      'plan', coalesce((select jsonb_agg(jsonb_build_object('due_on', q.due_on, 'amount', q.amount) order by q.due_on) from public.worthy_loan_plan q where q.loan_id = l.id), '[]'::jsonb)
    ) as x
    from public.worthy_loans l
    where (l.lender_email = me or l.borrower_email = me) and not (l.hidden_from_other and l.created_by <> auth.uid())
    order by l.created_at desc limit 500) s), '[]'::jsonb));
end $$;

-- a payment, recorded by either person
create or replace function public.loan_pay(p_id uuid, p_amount numeric, p_on date, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans := public.loan_get(p_id); me text := public.loans_me(); bal numeric;
begin
  bal := l.amount - public.loan_paid(p_id) - l.written_off;
  if l.status <> 'open' then raise exception 'This loan is already closed' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22023'; end if;
  if round(p_amount, 2) > bal then raise exception 'That is more than the balance left' using errcode = '22023'; end if;
  if (select count(*) from public.worthy_loan_payments where loan_id = p_id) >= 500 then raise exception 'Too many payments on this loan' using errcode = '54000'; end if;
  insert into public.worthy_loan_payments (loan_id, amount, paid_on, note, by_email) values (p_id, round(p_amount, 2), coalesce(p_on, current_date), nullif(btrim(coalesce(p_note, '')), ''), me);
  perform public.loan_refresh(p_id);
  if not l.hidden_from_other then insert into public.worthy_loan_outbox (kind, to_email, from_email, loan_id) values ('payment', case when l.lender_email = me then l.borrower_email else l.lender_email end, me, p_id); end if;
end $$;

-- remove a payment: only the person who recorded it
create or replace function public.loan_payment_remove(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare pid uuid; lid uuid;
begin
  select loan_id into lid from public.worthy_loan_payments where id = p_payment and by_email = public.loans_me();
  if lid is null then raise exception 'Only the person who recorded a payment can remove it' using errcode = '42501'; end if;
  perform public.loan_get(lid);
  delete from public.worthy_loan_payments where id = p_payment; perform public.loan_refresh(lid);
end $$;

-- dispute or clear a dispute on a payment: only the person who did NOT record it
create or replace function public.loan_payment_dispute(p_payment uuid, p_on boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare p public.worthy_loan_payments; l public.worthy_loans; me text := public.loans_me();
begin
  select * into p from public.worthy_loan_payments where id = p_payment; if not found then raise exception 'Payment not found' using errcode = '22023'; end if;
  l := public.loan_get(p.loan_id);
  if p.by_email = me then raise exception 'Ask the other person to dispute or accept this payment' using errcode = '42501'; end if;
  update public.worthy_loan_payments set disputed_by = case when p_on then me end, dispute_note = case when p_on then nullif(left(btrim(coalesce(p_note, '')), 300), '') end where id = p_payment;
  perform public.loan_refresh(p.loan_id);
  if p_on and not l.hidden_from_other then insert into public.worthy_loan_outbox (kind, to_email, from_email, loan_id) values ('dispute', p.by_email, me, p.loan_id); end if;
end $$;

-- dispute the loan itself (only the person who did not create it); the creator can withdraw a disputed or payment-free loan
create or replace function public.loan_dispute(p_id uuid, p_on boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans := public.loan_get(p_id); me text := public.loans_me();
begin
  if l.created_by = auth.uid() then raise exception 'Only the other person can dispute a loan you recorded' using errcode = '42501'; end if;
  update public.worthy_loans set disputed_by = case when p_on then me end, dispute_note = case when p_on then nullif(left(btrim(coalesce(p_note, '')), 300), '') end where id = p_id;
  if p_on then insert into public.worthy_loan_outbox (kind, to_email, from_email, loan_id) values ('dispute', case when l.lender_email = me then l.borrower_email else l.lender_email end, me, p_id); end if;
end $$;

create or replace function public.loan_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans := public.loan_get(p_id);
begin
  if l.created_by <> auth.uid() then raise exception 'Only the person who recorded a loan can delete it' using errcode = '42501'; end if;
  if exists (select 1 from public.worthy_loan_payments where loan_id = p_id) and l.disputed_by is null then raise exception 'This loan has payments. Ask the other person to dispute it, or write off the rest.' using errcode = '22023'; end if;
  delete from public.worthy_loans where id = p_id;
end $$;

-- instalment plan: the borrower sets it (replaces the old one)
create or replace function public.loan_set_plan(p_id uuid, p_plan jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans := public.loan_get(p_id); r jsonb; tot numeric := 0; n int := 0;
begin
  if public.loan_role(l) <> 'borrower' then raise exception 'Only the borrower plans the instalments' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_plan, '[]'::jsonb)) <> 'array' then raise exception 'Invalid plan' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_plan, '[]'::jsonb)) loop
    n := n + 1; if n > 60 then raise exception 'At most 60 instalments' using errcode = '22023'; end if;
    if (r ->> 'amount')::numeric <= 0 then raise exception 'Each instalment needs an amount above zero' using errcode = '22023'; end if;
    tot := tot + (r ->> 'amount')::numeric; perform (r ->> 'due_on')::date;
  end loop;
  if tot > l.amount - l.written_off then raise exception 'The instalments add up to more than the loan' using errcode = '22023'; end if;
  delete from public.worthy_loan_plan where loan_id = p_id;
  insert into public.worthy_loan_plan (loan_id, due_on, amount) select p_id, (e ->> 'due_on')::date, round((e ->> 'amount')::numeric, 2) from jsonb_array_elements(coalesce(p_plan, '[]'::jsonb)) e;
  update public.worthy_loans set due_mail_for = null, due_mail_n = 0 where id = p_id;
end $$;

-- the lender forgives all or part of the balance
create or replace function public.loan_writeoff(p_id uuid, p_amount numeric) returns void
language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans := public.loan_get(p_id); bal numeric;
begin
  if public.loan_role(l) <> 'lender' then raise exception 'Only the lender can write off a loan' using errcode = '42501'; end if;
  bal := l.amount - public.loan_paid(p_id) - l.written_off;
  if p_amount is null or p_amount <= 0 or round(p_amount, 2) > bal then raise exception 'Enter an amount up to the balance left' using errcode = '22023'; end if;
  update public.worthy_loans set written_off = written_off + round(p_amount, 2) where id = p_id;
  perform public.loan_refresh(p_id);
  if not l.hidden_from_other then insert into public.worthy_loan_outbox (kind, to_email, from_email, loan_id) values ('writeoff', l.borrower_email, l.lender_email, p_id); end if;
end $$;

-- "ask for repayment": the lender, once a week per loan
create or replace function public.loan_remind(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.worthy_loans := public.loan_get(p_id);
begin
  if public.loan_role(l) <> 'lender' then raise exception 'Only the lender can ask for repayment' using errcode = '42501'; end if;
  if l.status <> 'open' or l.hidden_from_other then raise exception 'Nothing to ask for on this loan' using errcode = '22023'; end if;
  if l.last_remind_at > now() - interval '7 days' then raise exception 'You already asked this week. Please wait a few days.' using errcode = '54000'; end if;
  update public.worthy_loans set last_remind_at = now() where id = p_id;
  insert into public.worthy_loan_outbox (kind, to_email, from_email, loan_id) values ('remind', l.borrower_email, l.lender_email, p_id);
end $$;

-- blocking a sender: their future entries with you are hidden from you, and they get no invite or reminder emails to you
create or replace function public.loan_block(p_email text, p_on boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare me text := public.loans_me(); o text := lower(btrim(coalesce(p_email, '')));
begin
  if auth.uid() is null or me = '' then raise exception 'Sign in with Google first' using errcode = '42501'; end if;
  if p_on then insert into public.worthy_loan_blocks (blocker_email, blocked_email) values (me, o) on conflict do nothing;
  else delete from public.worthy_loan_blocks where blocker_email = me and blocked_email = o; end if;
end $$;
create or replace function public.loan_blocks() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(blocked_email order by blocked_email), '[]'::jsonb) from public.worthy_loan_blocks where blocker_email = public.loans_me() $$;

-- unsubscribe link in an invite email (no sign-in needed): stops invites from that sender and blocks them
create or replace function public.loan_optout(p_token uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare i public.worthy_loan_invites;
begin
  select * into i from public.worthy_loan_invites where token = p_token; if not found then return false; end if;
  insert into public.worthy_loan_blocks (blocker_email, blocked_email) values (i.to_email, i.sender_email) on conflict do nothing;
  return true;
end $$;

-- administrator: counts only
create or replace function public.admin_loan_counts() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.worthy_is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('loans', (select count(*) from public.worthy_loans), 'open', (select count(*) from public.worthy_loans where status = 'open'),
    'disputed', (select count(*) from public.worthy_loans where disputed_by is not null), 'pending_invites', (select count(*) from public.worthy_loan_invites));
end $$;

-- for the loans-tick job (service role only): loans due soon or overdue, with the amount of mail still allowed
create or replace function public.loans_due_list() returns table (id uuid, borrower_email text, lender_email text, next_due date)
language sql stable security definer set search_path = public as $$
  select l.id, l.borrower_email, l.lender_email, public.loan_next_due(l.id) from public.worthy_loans l
  where l.status = 'open' and l.disputed_by is null and not l.hidden_from_other and public.loan_next_due(l.id) <= current_date + 3
    and (l.due_mail_for is distinct from public.loan_next_due(l.id) or (public.loan_next_due(l.id) < current_date and l.due_mail_n < 4 and l.due_mail_at <= now() - interval '7 days'))
$$;

revoke all on function public.loan_paid(uuid), public.loan_refresh(uuid), public.loan_next_due(uuid), public.loan_get(uuid), public.loan_joined(text), public.loans_due_list() from public, anon, authenticated;
revoke all on function public.loan_create(text, text, numeric, text, date, date, text, text), public.loan_list(), public.loan_pay(uuid, numeric, date, text),
  public.loan_payment_remove(uuid), public.loan_payment_dispute(uuid, boolean, text), public.loan_dispute(uuid, boolean, text), public.loan_delete(uuid),
  public.loan_set_plan(uuid, jsonb), public.loan_writeoff(uuid, numeric), public.loan_remind(uuid), public.loan_block(text, boolean), public.loan_blocks(),
  public.loan_optout(uuid), public.admin_loan_counts() from public, anon;
grant execute on function public.loan_create(text, text, numeric, text, date, date, text, text), public.loan_list(), public.loan_pay(uuid, numeric, date, text),
  public.loan_payment_remove(uuid), public.loan_payment_dispute(uuid, boolean, text), public.loan_dispute(uuid, boolean, text), public.loan_delete(uuid),
  public.loan_set_plan(uuid, jsonb), public.loan_writeoff(uuid, numeric), public.loan_remind(uuid), public.loan_block(text, boolean), public.loan_blocks(),
  public.admin_loan_counts() to authenticated;
grant execute on function public.loan_optout(uuid) to anon, authenticated;
grant execute on function public.loans_due_list(), public.loan_get(uuid), public.loan_joined(text), public.loan_next_due(uuid), public.loan_paid(uuid) to service_role;
