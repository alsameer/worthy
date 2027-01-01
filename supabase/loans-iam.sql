-- Lets an Inactive Account Manager contact see the loans of the person who named them, once access is open.
-- Run after BOTH iam.sql and loans.sql. Safe to run again. It reuses iam_grant_ok(), so it opens at exactly the same moment as the
-- rest of the records, needs the same verified Google email, and stops if the owner signs in again.
-- Shows the owner's own side of each loan only: who, amount, dates, status and balance. Notes, proof links and payment
-- notes are left out. The contact cannot change anything.
create or replace function public.iam_contact_loans(p_contact uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o text;
begin
  if not public.iam_grant_ok(p_contact) then raise exception 'No access is open'; end if;
  if not public.loans_on() then return '[]'::jsonb; end if;
  select i.owner_email into o from public.worthy_iam_contacts c join public.worthy_iam i on i.user_id = c.user_id where c.id = p_contact;
  o := lower(coalesce(o, ''));
  return coalesce((select jsonb_agg(jsonb_build_object(
      'role', case when l.lender_email = o then 'lender' else 'borrower' end,
      'other', case when l.lender_email = o then l.borrower_email else l.lender_email end,
      'amount', l.amount, 'currency', l.currency, 'start_date', l.start_date, 'due_date', l.due_date, 'status', l.status,
      'balance', l.amount - public.loan_paid(l.id) - l.written_off, 'disputed', l.disputed_by is not null) order by l.created_at desc)
    from public.worthy_loans l where l.lender_email = o or l.borrower_email = o), '[]'::jsonb);
end $$;
revoke all on function public.iam_contact_loans(uuid) from public, anon;
grant execute on function public.iam_contact_loans(uuid) to authenticated;
