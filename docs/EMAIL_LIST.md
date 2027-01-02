# Email list and free downloads

How freebies work on logicmanse.ca, and what must be set in Hostinger Reach.
The list itself lives only in Reach (see SITE_MASTER_BLUEPRINT section 13.5).

## Rules
- 5-page samples: emailed after sign-up (see "Free samples are emailed" below).
- Companion spreadsheets: a Reach form, email first, the download link is emailed.
- The free list (Reach form "Free pages list", `REACH_FORMS.newsletter`) is a card in the "Free, by email" block (`FreeByEmail.astro`).
- Every free download is emailed. The kindergarten printables and the Heart Health spare cards have their own forms and delivery emails since 2 Jan 2027.

## Turn on the optional list (about 5 minutes, in Reach)
1. Create a form "Free pages list". Fields: email (first name optional).
2. Add a consent tick box that is NOT ticked by default, with this wording:
   "Yes, email me news of new books and free printables from LogicManse Publications (info@logicmanse.ca). I can unsubscribe at any time."
3. Make the form refuse to submit without the tick.
4. Paste the form URL into `REACH_FORMS.newsletter` in `src/data/site.ts` and merge.

## How the seven Reach forms are set up (22 December 2026)
- One design: white, navy Merriweather/Georgia headings, Inter text, forest button (#1F6F4A).
- Rental, Renovation, Cookbook, Heart Health, Leia and Contact share the optional custom field `book_news` ("New books", "Free printables"). It is never ticked or required.
- "Free pages list" keeps a required consent tick, because news is all it sends.
- Contact messages are saved in the custom field `message`, on the person's contact in Reach. **Reach does not email you about new messages, so check Audience > Contacts daily.**
- Reach adds everyone who submits any form to Contacts. Send news only to the segment "News: said yes", never to all contacts.
- The five download emails are one HTML template, sent from LogicManse Publications <info@logicmanse.ca>.

## Check on every companion form (Leia, Rental, Heart Health, Renovation, Family Table)
- Any "add me to the list" box is unticked by default, with the wording above. A download alone must not subscribe anyone to marketing.
- Every campaign email has an unsubscribe link and a sender name (LogicManse Publications, info@logicmanse.ca).
- The delivery email is a plain transactional email (the link), without promotion unless they opted in.

## CASL (Canada's anti-spam law) checklist
- Express consent, recorded: form entries with date are kept in Reach.
- Identify the sender and give contact details: done in the wording above.
- Unsubscribe in every email, honoured within 10 business days.
- **Do not send any campaign until a mailing address is set.** It is required in commercial emails. Ani chooses what to use (a business or PO box address is better than a home address). Set it in Reach's email footer, not in this public repo.
- The contact form adds people to the news list only when they tick a box (`book_news`).
- Export the subscriber list periodically.

## Sign-up blocks on the site (2 January 2027)
- `FreeByEmail.astro` (home, books, free-samples) shows three public sign-ups: Leia color pack, 5 Family Table recipes, and the optional free list. Each opens its Reach form in an iframe on the page (`InlineSignup.astro`, loaded on click); without JavaScript it is a normal link.
- Rental, Renovation and Heart Health companions stay buyers-only and are not offered here.
- Umami events: `list-signup-click` with `where` = `<page>-<card>` (for example `home-leia-pack`).

## Free samples are emailed (2 January 2027)
- Every "free sample" button opens the Reach form "Free samples" (`REACH_FORMS.samples`) on the page. The automation "Free Samples Delivery" emails one message with the links to all seven PDFs. The "Free pages list" welcome email carries the same links.
- The PDFs sit in `public/dl/<unlisted folder>/` and are never linked from the site, only from those two emails. The old `/samples/*.pdf` addresses are gone (a Cloudflare redirect rule sends them to `/free-samples/`). `robots.txt` disallows `/dl/`.
- **How protected is it?** Soft. The folder name is unguessable and is not listed anywhere on the site, but the repo is public, so anyone who reads it (or is forwarded the email) can open the files. Hard protection needs the PDFs in the private R2 bucket behind signed links.
- The preview images (`public/samples/<slug>/page-N.jpg`) stay public: they are the advert.
- Gated too (2 Jan 2027): the Kindergarten printables (form `3ef486ad…`) and the Heart Health spare cards (form `1b68be53…`). The QR codes printed in those books still land on each book's `#companion` section, which now opens that book's sign-up; the PDFs sit in the same unlisted `public/dl/` folder and the old direct addresses redirect to the book's companion section (Cloudflare rule). Still free for book owners, delivered by email.
- When the PDFs are rebuilt (`tools/samples/build.py`), keep the folder name, or update both emails in Reach.
