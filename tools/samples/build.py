"""Build a free 5-page sample PDF for each book.

Each sample = a branded welcome page + 5 real pages from the book + a
"get the full book" page with links and a QR code. The welcome and closing
pages are written as HTML and printed by headless Chrome, then merged with
the book pages by pikepdf. Prices are deliberately not printed: they change,
and a PDF someone downloaded months ago cannot be updated.
"""
import base64, io, json, subprocess, sys, pathlib
import pikepdf, qrcode, pypdfium2 as pdfium
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent
SITE = pathlib.Path('/home/claude/work/logicmanse-site')
OUT = SITE / 'public' / 'samples'
# The PDFs are emailed, not linked from the site: they live under an unlisted
# folder (see docs/EMAIL_LIST.md, 'Free samples are emailed').
PDF_OUT = SITE / 'public' / 'dl' / 'firomen5gydyrohr5gbbiadf'
BOOKS = json.loads((ROOT / 'books.json').read_text())

NAVY, FOREST = '#0B1F3A', '#1F6F4A'

def data_uri(path, mime='image/jpeg'):
    return f'data:{mime};base64,' + base64.b64encode(pathlib.Path(path).read_bytes()).decode()

def qr_uri(url):
    img = qrcode.make(url, box_size=10, border=1)
    buf = io.BytesIO(); img.save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()

CSS = f"""
@page {{ size: 8.5in 11in; margin: 0; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; font-family: 'Inter', sans-serif; color: #1e293b; }}
.page {{ width: 8.5in; height: 11in; position: relative; overflow: hidden; page-break-after: always; }}
.band {{ background: {NAVY}; color: #fff; padding: 0.55in 0.7in 0.5in; }}
.brand {{ font-size: 10pt; letter-spacing: .18em; text-transform: uppercase; opacity: .75; }}
.tag {{ display: inline-block; margin-top: .28in; background: {FOREST}; color: #fff; font-weight: 700; font-size: 11pt; letter-spacing: .08em; text-transform: uppercase; padding: 6px 14px; border-radius: 999px; }}
h1 {{ font-family: 'Gelasio', Georgia, serif; font-weight: 700; font-size: 30pt; line-height: 1.12; margin: .16in 0 .1in; }}
.sub {{ font-size: 12.5pt; line-height: 1.45; opacity: .9; max-width: 6.6in; }}
.body {{ padding: .45in .7in 0; display: grid; grid-template-columns: 2.55in 1fr; gap: .45in; }}
.cover {{ width: 2.55in; border-radius: 6px; box-shadow: 0 10px 26px rgba(11,31,58,.28); }}
h2 {{ font-family: 'Gelasio', Georgia, serif; color: {NAVY}; font-size: 16pt; margin: 0 0 .1in; }}
ol {{ margin: 0; padding-left: 1.2em; font-size: 11.5pt; line-height: 1.55; }}
ol li {{ margin-bottom: 4px; }}
ol li b {{ color: {NAVY}; }}
.note {{ margin: .3in .7in 0; padding: .16in .2in; border: 1px solid #cbd5e1; border-radius: 10px; background: #f8fafc; font-size: 10.5pt; line-height: 1.5; }}
.note b {{ color: {NAVY}; }}
.foot {{ position: absolute; bottom: .4in; left: .7in; right: .7in; font-size: 8.5pt; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 8px; }}
ul.inside {{ margin: 0; padding-left: 1.1em; font-size: 11pt; line-height: 1.5; }}
ul.inside li {{ margin-bottom: 5px; }}
.buy {{ display: grid; grid-template-columns: 1fr 1fr; gap: .22in; margin: .3in .7in 0; }}
.btn {{ display: block; text-decoration: none; text-align: center; border-radius: 10px; padding: .17in .1in; color: #fff; font-weight: 700; font-size: 13pt; }}
.btn small {{ display: block; font-weight: 500; font-size: 9pt; opacity: .85; margin-bottom: 3px; letter-spacing: .06em; text-transform: uppercase; }}
.etsy {{ background: {FOREST}; }} .amz {{ background: {NAVY}; }}
.qr {{ display: flex; gap: .25in; align-items: center; margin: .32in .7in 0; padding: .18in; border: 1px dashed #94a3b8; border-radius: 12px; }}
.qr img {{ width: 1.25in; height: 1.25in; }}
.qr p {{ margin: 0; font-size: 11pt; line-height: 1.5; }}
.qr a {{ color: {FOREST}; font-weight: 700; }}
"""

def welcome_html(b):
    items = ''.join(f'<li><b>{p["label"]}</b> — {p["why"]}</li>' for p in b['pages'])
    return f"""<div class="page">
  <div class="band">
    <div class="brand">LogicManse Publications</div>
    <div class="tag">Free {len(b["pages"])}-page sample</div>
    <h1>{b['title']}</h1>
    <div class="sub">{b['hook']}</div>
  </div>
  <div class="body">
    <img class="cover" src="{data_uri(SITE / 'public' / b['cover'])}">
    <div>
      <h2>Your {len(b["pages"])} sample pages</h2>
      <ol>{items}</ol>
    </div>
  </div>
  <div class="note"><b>Printing tip:</b> {b['print_tip']}</div>
  <div class="foot"><span>Sample pages from {b['title']} · © 2026 @Antz, LogicManse Publications</span><span>Free sample for personal use · logicmanse.ca</span></div>
</div>"""

def closing_html(b):
    inside = ''.join(f'<li>{x}</li>' for x in b['inside'])
    url = f"https://www.logicmanse.ca{b['href']}?utm_source=sample&utm_medium=pdf&utm_campaign={b['slug']}"
    amazon = b.get('amazon')
    buy = f"""<a class="btn etsy" href="{b['etsy']}"><small>Printable PDF · instant download</small>Get it on Etsy</a>"""
    buy += f"""<a class="btn amz" href="{amazon}"><small>{b.get('amazon_label','Paperback · delivered')}</small>Get it on Amazon</a>""" if amazon else ''
    return f"""<div class="page">
  <div class="band">
    <div class="brand">LogicManse Publications</div>
    <h1>Liked the sample? The full book has much more.</h1>
    <div class="sub">{b['full_line']}</div>
  </div>
  <div style="padding:.4in .7in 0">
    <h2>What you get in the full book</h2>
    <ul class="inside">{inside}</ul>
  </div>
  <div class="buy">{buy}</div>
  <div class="qr"><img src="{qr_uri(url)}"><p>Scan to see the book, today's prices and the free bonus that comes with it:<br><a href="{url}">logicmanse.ca{b['href']}</a><br>Questions? <a href="https://www.logicmanse.ca/contact/">logicmanse.ca/contact</a></p></div>
  <div class="foot"><span>© 2026 @Antz, LogicManse Publications · Ontario, Canada</span><span>{b['title']}</span></div>
</div>"""

def chrome_pdf(html, out):
    src = ROOT / 'tmp.html'
    src.write_text(f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}</style></head><body>{html}</body></html>')
    subprocess.run(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer',
                    f'--print-to-pdf={out}', src.as_uri()], check=True, capture_output=True)

def letter_wrap(pdf, page):
    """Place a smaller page (the 5.5 x 8.5 pocket book) at actual size on Letter, centred, with a cut line."""
    w, h = float(page.mediabox[2]), float(page.mediabox[3])
    W, H = 612, 792
    if abs(w - W) < 2 and abs(h - H) < 2:
        return page
    new = pdf.add_blank_page(page_size=(W, H))
    xobj = page.as_form_xobject()
    name = new.add_resource(xobj, pikepdf.Name.XObject)
    dx, dy = (W - w) / 2, (H - h) / 2
    content = (f'q 0.6 g 0.5 w [4 3] 0 d {dx:.2f} {dy:.2f} {w:.2f} {h:.2f} re S Q '
               f'q 1 0 0 1 {dx:.2f} {dy:.2f} cm {name} Do Q').encode()
    new.Contents = pdf.make_stream(content)
    return new

def build(b):
    src = ROOT.parent / b['source']
    if not src.exists():
        print('missing source', src); return
    OUT.mkdir(parents=True, exist_ok=True)
    PDF_OUT.mkdir(parents=True, exist_ok=True)
    chrome_pdf(welcome_html(b), ROOT / 'w.pdf')
    chrome_pdf(closing_html(b), ROOT / 'c.pdf')
    out = pikepdf.new()
    with pikepdf.open(ROOT / 'w.pdf') as w: out.pages.extend(w.pages)
    book = pikepdf.open(src)
    if b.get('rasterize'):
        # Pages that share one huge resource dictionary (the cookbook's photos)
        # would drag every photo along; render just these pages instead.
        doc = pdfium.PdfDocument(str(src))
        ims = [doc[p['page'] - 1].render(scale=150 / 72).to_pil().convert('RGB') for p in b['pages']]
        tmp = ROOT / 'r.pdf'
        ims[0].save(tmp, save_all=True, append_images=ims[1:], resolution=150, quality=80)
        book = pikepdf.open(tmp)
        b = {**b, 'pages': [{**p, 'page': i + 1} for i, p in enumerate(b['pages'])]}
    for p in b['pages']:
        pg = book.pages[p['page'] - 1]
        out.pages.append(pg)
        last = out.pages[-1]
        if abs(float(last.mediabox[2]) - 612) > 2:
            # pocket-size page: rebuild it on a Letter sheet
            wrapped = letter_wrap(out, last)
            del out.pages[-2]
    with pikepdf.open(ROOT / 'c.pdf') as c: out.pages.extend(c.pages)
    out.docinfo['/Title'] = f"{b['title']} — Free {len(b['pages'])}-page sample"
    out.docinfo['/Author'] = '@Antz, LogicManse Publications'
    dest = PDF_OUT / f"{b['slug']}-free-sample.pdf"
    out.save(dest, compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    # Preview images for the website: the 5 book pages
    prev = OUT / b['slug']; prev.mkdir(exist_ok=True)
    doc = pdfium.PdfDocument(str(dest))
    for i in range(1, len(b["pages"]) + 1):
        im = doc[i].render(scale=500 / 612).to_pil().convert('RGB')
        im.save(prev / f'page-{i}.jpg', quality=82)
    doc[0].render(scale=500 / 612).to_pil().convert('RGB').save(prev / 'welcome.jpg', quality=82)
    print(b['slug'], len(out.pages), 'pages', round(dest.stat().st_size / 1e6, 2), 'MB')

if __name__ == '__main__':
    only = sys.argv[1:]
    for b in BOOKS:
        if not only or b['slug'] in only:
            build(b)
