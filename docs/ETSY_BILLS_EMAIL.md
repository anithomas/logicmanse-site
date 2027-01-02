# Etsy bills from email

The admin Worker reads Etsy's monthly card bills ("Your payment of CA$… has been
received") and adds them to Costs as "Etsy fees" (CAD, by the month charged).

How it works: a Gmail filter forwards only `billing@etsy.com` mail to a private
address on a Cloudflare Email Routing subdomain. Its rule runs the Worker
(`email()` in `src/index.ts`, logic in `src/etsyBills.ts`). The Worker keeps a
message only if the sender is billing@etsy.com, Etsy's DKIM passed, the subject
is the bill, the amount is under CA$500 and the date is recent. It stores only
the month and amount, and remembers the message id for 60 days so a repeat adds
nothing. Anything else is dropped.

Setup (once; the private address and Gmail details are never written here):
1. Cloudflare -> logicmanse.ca -> Email -> Email Routing: enable it on a
   subdomain (not the root, so mail for the main addresses is untouched), which
   adds MX and TXT records for that subdomain only.
2. Create a custom address with a long random name there, action "Send to a
   Worker" -> logicmanse-admin.
3. Gmail -> Settings -> Forwarding: add that address (Gmail sends a confirmation
   code to it), then a filter "from:billing@etsy.com" -> Forward to it.
Not included: fees Etsy takes from sale proceeds send no bill email.
