"""Square 720x720 silent hero loop for /books/leia-coloring-book/ (public/leia-coloring-book/promo-video.mp4)
and its poster (video-poster.jpg). Rebuilt 28 Nov 2026 for the v5 book: new cover, 110 pages, ages 4-8,
large-print story pages, free color pack.

python hero_square.py <book-folder> <out-dir>
  <book-folder> = ...\\Low Content Multi books\\Leia Coloring Book
Needs PyMuPDF, Pillow and ffmpeg on PATH."""
import os, subprocess, sys, tempfile
import fitz
from PIL import Image, ImageDraw, ImageFilter, ImageFont

BOOK, OUT = sys.argv[1], sys.argv[2]
INTERIOR = os.path.join(BOOK, r"03_Build_Sources_v5\output\Leia_Interior_109pages_KDP_v5.pdf")
PACK = os.path.join(BOOK, r"01_Upload_Ready_v5_2026-11-28\Free_ColorPack_for_Site\leias-color-pack.pdf")
COVER = os.path.join(BOOK, r"01_Upload_Ready_v5_2026-11-28\Listing_and_APlus\SuperLeia_FrontCover_2560x3300_v4.jpg")
PHOTO = os.path.join(BOOK, r"03_Build_Sources_v5\build_scripts\leia_photo.jpeg")
S = 720
NAVY, PINK, TEAL, GREEN, BG = (27, 42, 74), (214, 51, 108), (20, 128, 140), (40, 130, 80), (253, 246, 238)
F = r"C:\Windows\Fonts\\"
B = lambda z: ImageFont.truetype(F + "segoeuib.ttf", z)
R = lambda z: ImageFont.truetype(F + "segoeui.ttf", z)


def page(pdf, i, w):
    d = fitz.open(pdf); p = d[i]
    pix = p.get_pixmap(dpi=200, clip=fitz.Rect(9, 9, p.rect.width - 9, p.rect.height - 9) if pdf == INTERIOR else None)
    im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)


def card(base, im, xy, shadow=10):
    x, y = xy
    sh = Image.new("RGBA", (im.width + 40, im.height + 40), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rectangle((20, 20 + shadow, 20 + im.width, 20 + im.height + shadow), fill=(60, 40, 60, 70))
    base.paste(sh.filter(ImageFilter.GaussianBlur(9)), (x - 20, y - 20), sh.filter(ImageFilter.GaussianBlur(9)))
    base.paste(im, (x, y))


def bg():
    im = Image.new("RGB", (S, S), BG); d = ImageDraw.Draw(im)
    d.ellipse((-160, -160, 220, 220), fill=(250, 220, 232)); d.ellipse((520, 540, 900, 920), fill=(221, 238, 226))
    return im


def ctext(d, y, s, f, fill):
    d.text((S / 2, y), s, font=f, fill=fill, anchor="ma")


def slide_cover():
    im = bg(); d = ImageDraw.Draw(im)
    c = Image.open(COVER).convert("RGB"); c = c.resize((356, round(3300 * 356 / 2560)), Image.LANCZOS)
    card(im, c, ((S - 356) // 2, 34))
    ctext(d, 520, "Super Leia to the Rescue!", B(40), NAVY)
    ctext(d, 572, "A Coloring & Activity Adventure  ·  8.5 x 11 in", R(24), NAVY)
    d.rounded_rectangle((150, 620, 570, 674), 27, fill=PINK)
    ctext(d, 631, "Paperback + PDF  ·  110 pages", B(24), (255, 255, 255))
    return im


def slide_inside():
    im = bg(); d = ImageDraw.Draw(im)
    ctext(d, 26, "WHAT'S INSIDE", B(40), PINK)
    ctext(d, 78, "Coloring, big-print stories, puzzles & games", R(24), NAVY)
    for k, (pg, xy) in enumerate(((7, (40, 118)), (60, (370, 118)), (9, (40, 392)), (30, (370, 392)))):
        pim = page(INTERIOR, pg, 300).crop((0, 0, 300, 252))
        card(im, pim, xy)
    ctext(d, 668, "30 coloring pages · 40 story pages · mazes · word searches", R(20), NAVY)
    return im


def slide_color():
    im = Image.new("RGB", (S, S), NAVY); d = ImageDraw.Draw(im)
    ctext(d, 30, "COLOR IT YOUR WAY", B(38), (255, 255, 255))
    bw = page(INTERIOR, 79, 310); col = page(PACK, 27, 330)
    col = col.crop((10, 24, 320, 424))
    card(im, bw.crop((0, 0, 310, 400)), (40, 120)); card(im, col, (370, 120))
    d.text((195, 548), "Black-and-white page", font=R(20), fill=(255, 255, 255), anchor="ma")
    d.text((525, 548), "Free full-color guide", font=R(20), fill=(255, 255, 255), anchor="ma")
    ctext(d, 612, "Every coloring page has a free color reference page", R(22), (230, 230, 240))
    return im


def slide_details():
    im = bg(); d = ImageDraw.Draw(im)
    ctext(d, 30, "THE DETAILS", B(40), PINK)
    c = Image.open(COVER).convert("RGB").resize((230, 296), Image.LANCZOS); card(im, c, (50, 150))
    rows = [("110 pages", "coloring & activity book"), ("8.5 x 11 in", "paperback, or print at home"),
            ("Ages 4-8", "with a full answer key"), ("Big-print stories", "40 story pages kids can read along"),
            ("Free bonus", "color pack with real photos of Leia")]
    y = 140
    for a, b in rows:
        d.text((320, y), a, font=B(30), fill=NAVY); d.text((320, y + 38), b, font=R(20), fill=(90, 90, 100)); y += 92
    return im


def slide_leia():
    im = bg(); d = ImageDraw.Draw(im)
    ph = Image.open(PHOTO).convert("RGB").crop((300, 700, 1622, 2200)); ph = ph.resize((420, round(ph.height * 420 / ph.width)), Image.LANCZOS)
    ph = ph.crop((0, 0, 420, 440))
    d.rounded_rectangle(((S - 440) // 2, 30, (S + 440) // 2, 490), 18, fill=(255, 255, 255))
    im.paste(ph, ((S - 420) // 2, 40))
    ctext(d, 520, "MEET THE REAL LEIA", B(40), NAVY)
    ctext(d, 578, "Part Samoyed, part Border Collie,", R(24), NAVY)
    ctext(d, 612, "and entirely in charge of the backyard.", R(24), NAVY)
    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    slides = [slide_cover(), slide_inside(), slide_color(), slide_details(), slide_leia()]
    tmp = tempfile.mkdtemp()
    for i, s in enumerate(slides):
        s.save(os.path.join(tmp, f"s{i}.png"))
    slides[0].save(os.path.join(OUT, "video-poster.jpg"), quality=88)
    dur, fade = 3.4, 0.6
    args = ["ffmpeg", "-v", "error", "-y"]
    for i in range(len(slides)):
        args += ["-loop", "1", "-t", str(dur), "-i", os.path.join(tmp, f"s{i}.png")]
    chain, last = [], "[0:v]"
    for i in range(1, len(slides)):
        off = i * (dur - fade)
        chain.append(f"{last}[{i}:v]xfade=transition=fade:duration={fade}:offset={off:.2f}[v{i}]"); last = f"[v{i}]"
    args += ["-filter_complex", ";".join(chain) + f";{last}format=yuv420p[out]", "-map", "[out]", "-r", "30",
             "-c:v", "libx264", "-crf", "24", "-preset", "slow", "-movflags", "+faststart", "-an",
             os.path.join(OUT, "promo-video.mp4")]
    subprocess.run(args, check=True)
    for i, s in enumerate(slides):
        s.save(os.path.join(OUT, f"_check_slide{i}.png"))
    print("ok")


if __name__ == "__main__":
    main()
