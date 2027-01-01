# Friends and family loans: setup

The feature is built but **off**. Nothing changes for users until you turn it on.

1. Supabase SQL Editor: run `supabase/loans.sql` (needs `admin.sql` first). Safe to run again.
2. Deploy the function `loans-tick` from `supabase/functions/loans-tick` with **Verify JWT off**. It uses the same secrets as `iam-tick` (`RESEND_API_KEY`, `IAM_FROM`, `APP_URL`), so nothing new to add. The Resend domain must be verified, otherwise invites cannot be sent.
3. Run `supabase/loans-cron.sql` (needs `iam-cron.sql` run once before). This sends queued emails every 15 minutes.
4. (Optional) Run `supabase/loans-iam.sql` so Inactive Account Manager contacts can see the loans of the person who named them once access opens (needs `iam.sql` too).
5. In /admin, Feature flags, turn on **Friends and family loans**. Users with Google sync then see it under More.

How it behaves
- Either person can record a loan, and it counts at once. The other person is emailed; if they are not on Worthy, they get up to 4 weekly reminders, with a "stop these emails" link, then nothing more.
- The borrower plans instalments. Either person can record a payment; the other can mark it as wrong (disputed loans and payments are left out of totals until cleared).
- The lender can ask for repayment (once a week per loan) and write off part or all of the balance.
- A person can block a sender. Loans are never deleted by the other side if they have payments.
- Due-date emails go to the borrower 3 days before, then weekly while overdue (4 at most). Emails never show amounts.

Privacy: unlike the rest of Worthy, loan rows are not end-to-end encrypted. Both people must be able to read them and a friend may not have an account yet. They are reachable only through the loan functions by the two people on a loan. /admin shows counts only (`admin_loan_counts`).
