# Free 5-page samples

`build.py` makes the PDFs in `public/dl/<unlisted folder>/` (emailed to people who sign up, never linked on the site; welcome page, 5 book
pages, closing page with buy buttons and a QR code) and the preview images in
`public/samples/<slug>/`. Which pages, and the wording, live in `books.json`.

The full book PDFs are not in git. Copy them next to this folder's parent
(the `source` paths in books.json, e.g. `rental.pdf`) from
`C:\Users\aniph\OneDrive\claude\Low Content Multi books\...` and
`...\Cook Book Digital Product\Family Table Favorites HQ\...`, then run
`python3 build.py` (needs pikepdf, pypdfium2, Pillow, qrcode and Chrome).
After changing pages or wording, update `src/data/samples.ts` to match.
