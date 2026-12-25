# If something goes wrong

A draft to be checked by a lawyer. India's data protection rules expect affected people to be told without delay, and the Data Protection Board to get a first notice without delay and details within 72 hours.

1. **Contain.** Rotate the affected key. Switch off the feature at /admin (AI, sharing, emails, reports). If code is affected, roll back the last deployment in Vercel.
2. **Record.** Time found, who found it, what is known. Save the Supabase, Vercel and Resend logs before they expire.
3. **Work out what was exposed.** The database holds emails, dates, who shares with whom, and encrypted records. Records cannot be read without a person's passphrase. **A change to the app's own code is the serious case**, because it runs where passphrases are typed. Compare the live files with the repository.
4. **Tell people.** In plain words: what happened, what was and was not exposed, what we did, what they should do. If passphrases may be exposed, ask them to change passphrase and recovery key.
5. **Tell the Board** through its portal, and CERT-In within 6 hours if the incident is of a kind it lists.
6. **Afterwards.** Write down the cause and the fix.

Contact and decision owner: to be filled in before opening to everyone.
