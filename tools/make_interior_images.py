"""Two-page 'look inside' stills for the Leia product pages, cut from the current interior PDFs.
  python tools/make_interior_images.py <superleia_interior.pdf> <kindergarten_interior.pdf>
Writes public/leia-coloring-book/interior-pages.jpg and public/leia-kindergarten-workbook/interior-page.jpg (1200x1200).
Re-run whenever an interior is rebuilt so the site shows the pages buyers actually get."""
import os, sys
import fitz
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def page(pdf, pno, w, trim):
    d = fitz.open(pdf); p = d[pno - 1]
    clip = fitz.Rect(9, 9, p.rect.width - 9, p.rect.height - 9) if trim else None
    pix = p.get_pixmap(dpi=150, clip=clip)
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)


def compose(pdf, pages, bg, out, trim):
    S = 1200; im = Image.new("RGB", (S, S), bg)
    for (pno, x, y) in pages:
        pg = page(pdf, pno, 520, trim)
        sh = Image.new("RGBA", (pg.width + 80, pg.height + 80), (0, 0, 0, 0))
        ImageDraw.Draw(sh).rectangle((40, 52, 40 + pg.width, 52 + pg.height), fill=(0, 0, 0, 70))
        sh = sh.filter(ImageFilter.GaussianBlur(14))
        im.paste(sh, (x - 40, y - 40), sh)
        im.paste(pg, (x, y))
    im.save(out, quality=86, optimize=True)
    print(out)


if __name__ == "__main__":
    sl, kg = sys.argv[1], sys.argv[2]
    compose(sl, [(80, 50, 230), (61, 630, 270)], (247, 214, 224), os.path.join(ROOT, r"public\leia-coloring-book\interior-pages.jpg"), True)
    compose(kg, [(10, 50, 243), (73, 630, 283)], (248, 193, 80), os.path.join(ROOT, r"public\leia-kindergarten-workbook\interior-page.jpg"), False)
