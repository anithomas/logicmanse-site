import json, sys, subprocess, math, os
import numpy as np, cv2, pypdfium2 as pdfium
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from cfg import BOOKS
W,H,FPS=1080,1920,30
NAVY=(11,31,58); FOREST=(31,111,74); WHITE=(255,255,255)
F='/usr/share/fonts/opentype/inter/'; G='/usr/share/fonts/truetype/google-fonts/ofl/gelasio/Gelasio[wght].ttf'
def inter(w,s): return ImageFont.truetype(F+f'Inter-{w}.otf',s)
def gel(s):
    f=ImageFont.truetype(G,s)
    try: f.set_variation_by_name('Bold')
    except Exception: pass
    return f
SAMPLES='/home/claude/samples'; SITE='/home/claude/work/logicmanse-site/public'
CFG={b['slug']:b for b in json.load(open(SAMPLES+'/gen/books.json'))}

def wrap(d,text,font,maxw):
    words=text.split(); lines=[]; cur=''
    for w in words:
        t=(cur+' '+w).strip()
        if d.textlength(t,font=font)<=maxw: cur=t
        else: lines.append(cur); cur=w
    lines.append(cur); return lines

def text_layer(lines_spec,width=W):
    """lines_spec: list of (text,font,fill,maxw,gap). returns RGBA, height."""
    tmp=ImageDraw.Draw(Image.new('L',(1,1)))
    rows=[]
    for text,font,fill,maxw,gap in lines_spec:
        for ln in wrap(tmp,text,font,maxw):
            bb=tmp.textbbox((0,0),ln,font=font); rows.append((ln,font,fill,bb[3]-bb[1]+gap,bb[1]))
    h=sum(r[3] for r in rows)+10
    im=Image.new('RGBA',(width,h),(0,0,0,0)); d=ImageDraw.Draw(im); y=0
    for ln,font,fill,lh,off in rows:
        tw=d.textlength(ln,font=font); d.text(((width-tw)/2,y-off),ln,font=font,fill=fill); y+=lh
    return im

def shadowed(img,rad=28,pad=60,op=150):
    w,h=img.size; L=Image.new('RGBA',(w+2*pad,h+2*pad),(0,0,0,0))
    sh=Image.new('L',(w+2*pad,h+2*pad),0); ImageDraw.Draw(sh).rectangle((pad,pad+14,pad+w,pad+h+14),fill=op)
    sh=sh.filter(ImageFilter.GaussianBlur(rad)); L.putalpha(sh)
    L.paste(img,(pad,pad),img if img.mode=='RGBA' else None); return L

def pill(text,font,bg,fg,padx=34,pady=18):
    tmp=ImageDraw.Draw(Image.new('L',(1,1))); bb=tmp.textbbox((0,0),text,font=font)
    w=bb[2]-bb[0]+2*padx; h=bb[3]-bb[1]+2*pady
    im=Image.new('RGBA',(w,h),(0,0,0,0)); d=ImageDraw.Draw(im)
    d.rounded_rectangle((0,0,w-1,h-1),radius=h//2,fill=bg); d.text((padx-bb[0],pady-bb[1]),text,font=font,fill=fg); return im

def bg():
    y,x=np.mgrid[0:H,0:W]; r=np.sqrt(((x-W/2)/W)**2+((y-H*0.45)/H)**2)
    t=np.clip(r*1.6,0,1)[...,None]
    c1=np.array([28,52,88]); c0=np.array(NAVY)
    a=(c1*(1-t)+c0*t).astype(np.uint8); return Image.fromarray(a,'RGB').convert('RGBA')

def ease(t): t=min(max(t,0),1); return 1-(1-t)**3
def back(t):
    t=min(max(t,0),1); c=1.7; return 1+(c+1)*(t-1)**3+c*(t-1)**2

def place(frame,layer,cx,cy,scale=1.0,alpha=1.0):
    if alpha<=0.01: return
    L=layer
    if abs(scale-1)>0.002: L=L.resize((max(1,int(L.width*scale)),max(1,int(L.height*scale))),Image.BILINEAR)
    if alpha<0.999:
        a=L.getchannel('A').point(lambda v:int(v*alpha)); L=L.copy(); L.putalpha(a)
    frame.alpha_composite(L,(int(cx-L.width/2),int(cy-L.height/2)),) if (cx-L.width/2>=0 and cy-L.height/2>=0 and cx+L.width/2<=W and cy+L.height/2<=H) else paste_clip(frame,L,int(cx-L.width/2),int(cy-L.height/2))

def paste_clip(frame,L,x,y):
    x0,y0=max(x,0),max(y,0); x1,y1=min(x+L.width,W),min(y+L.height,H)
    if x1<=x0 or y1<=y0: return
    frame.alpha_composite(L.crop((x0-x,y0-y,x1-x,y1-y)),(x0,y0))

def page_images(slug):
    c=CFG[slug]; src=c['source']
    if slug=='heart-health-pocket-companion': src='pocket.pdf'
    doc=pdfium.PdfDocument(f'{SAMPLES}/{src}'); out=[]
    for p in c['pages']:
        pg=doc[p['page']-1]; w=pg.get_width(); sc=1000/w
        out.append(pg.render(scale=sc).to_pil().convert('RGBA'))
    return out

def build(slug):
    c=CFG[slug]; b=BOOKS[slug]
    base=bg(); brand=text_layer([("LOGICMANSE PUBLICATIONS",inter('Bold',30),(255,255,255,150),1000,0)])
    cover=Image.open(f"{SITE}/images/{c['cover']}" if os.path.exists(f"{SITE}/images/{c['cover']}") else f"{SITE}/{c['cover']}").convert('RGBA')
    # --- hook
    kicker=text_layer([(b['kicker'],inter('SemiBold',50),(255,255,255,210),960,14)])
    hook=text_layer([(b['hook'],gel(100),WHITE,960,14)])
    free=pill("FREE  ·  NO SIGN-UP",inter('ExtraBold',40),FOREST,WHITE)
    cv=cover.resize((560,int(cover.height*560/cover.width))); cvS=shadowed(cv)
    # --- pages
    pages=page_images(slug); pl=[]
    for i,(im,p) in enumerate(zip(pages,c['pages'])):
        tw=780 if im.height/im.width<1.4 else 660
        th=int(im.height*tw/im.width)
        if th>1040: th=1040; tw=int(im.width*th/im.height)
        card=shadowed(im.resize((tw,th),Image.LANCZOS),pad=50)
        tag=pill(f"FREE PAGE {i+1} OF {len(pages)}",inter('ExtraBold',36),FOREST,WHITE,28,14)
        lab=text_layer([(p['label'],inter('Bold',58),WHITE,960,6)])
        why=p['why'][0].upper()+p['why'][1:]
        wl=text_layer([(why,inter('Regular',38),(255,255,255,215),900,10)])
        pl.append((card,tag,lab,wl))
    # --- full book
    fh=text_layer([("The full book has",gel(84),WHITE,960,0)])
    cv2_=shadowed(cover.resize((400,int(cover.height*400/cover.width))))
    bl=[]
    for t in b['bullets']:
        f=inter('SemiBold',50); tmp=ImageDraw.Draw(Image.new('L',(1,1)))
        tw=tmp.textlength(t,font=f); w=int(tw)+110
        im=Image.new('RGBA',(min(w,1040),80),(0,0,0,0)); d=ImageDraw.Draw(im)
        d.ellipse((0,12,56,68),fill=FOREST); d.line((14,40,25,52),fill=WHITE,width=7); d.line((25,52,44,28),fill=WHITE,width=7)
        d.text((80,10),t,font=f,fill=WHITE); bl.append(im)
    # --- cta
    c1=text_layer([(f"Try {len(c['pages'])} pages",gel(118),WHITE,1000,6),("FREE",gel(170),(120,214,160),1000,0)])
    url=pill("logicmanse.ca/free-samples",inter('ExtraBold',54),WHITE,NAVY,44,30)
    c2=text_layer([("No sign-up  ·  Print tonight",inter('SemiBold',46),(255,255,255,225),1000,18),(b['cta_sub'],inter('Regular',38),(255,255,255,170),1000,0)])
    c3=text_layer([("Full book on Etsy & Amazon",inter('Bold',40),WHITE,1000,0)])

    T_HOOK=2.8; T_PG=2.1 if len(pl)<=5 else 1.75; T_P0=T_HOOK; T_FULL=T_P0+len(pl)*T_PG; T_CTA=T_FULL+4.4; T_END=T_CTA+4.2
    N=int(T_END*FPS)
    out=f'/home/claude/shorts/out/{slug}-silent.mp4'; os.makedirs('/home/claude/shorts/out',exist_ok=True)
    ff=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-',
        '-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-movflags','+faststart',out],stdin=subprocess.PIPE)
    for n in range(N):
        t=n/FPS; fr=base.copy()
        place(fr,brand,W/2,110,alpha=0.9)
        if t<T_HOOK:
            k=t
            place(fr,kicker,W/2,330,alpha=ease(k/0.4))
            place(fr,hook,W/2,560,scale=0.85+0.15*back((k-0.25)/0.45),alpha=ease((k-0.25)/0.3))
            place(fr,free,W/2,790,scale=back((k-0.7)/0.4),alpha=ease((k-0.7)/0.2))
            place(fr,cvS,W/2,1300+500*(1-ease((k-0.45)/0.6)),scale=1+0.03*k,alpha=ease((k-0.45)/0.3))
        elif t<T_FULL:
            i=int((t-T_P0)//T_PG); k=(t-T_P0)-i*T_PG
            card,tag,lab,wl=pl[i]
            if k<0.35 and i>0:
                pk=k/0.35; oc=pl[i-1][0]
                place(fr,oc,W/2-1100*ease(pk),1000,scale=1.04)
            x=W/2+1100*(1-ease(k/0.35))
            place(fr,card,x,1000,scale=1+0.04*k/T_PG)
            place(fr,tag,W/2,270,scale=back(k/0.3) if i==0 else 1,alpha=ease(k/0.2))
            place(fr,lab,W/2,375,alpha=ease((k-0.1)/0.25))
            place(fr,wl,W/2,1600,alpha=ease((k-0.3)/0.3))
        elif t<T_CTA:
            k=t-T_FULL
            place(fr,fh,W/2,280,alpha=ease(k/0.35),scale=0.9+0.1*ease(k/0.35))
            place(fr,cv2_,W/2,690,scale=0.9+0.1*back((k-0.1)/0.5)+0.02*k/4,alpha=ease((k-0.1)/0.3))
            for j,im in enumerate(bl):
                kk=(k-0.7-0.35*j)/0.35
                place(fr,im,W/2+120*(1-ease(kk)),1130+130*j,alpha=ease(kk))
        else:
            k=t-T_CTA
            place(fr,cv2_,W/2,480,scale=0.75,alpha=0.9*ease(k/0.3))
            place(fr,c1,W/2,930,scale=0.8+0.2*back(k/0.45),alpha=ease(k/0.25))
            pul=1+0.035*math.sin(max(0,k-1.0)*2*math.pi*1.1)*(k>1.0)
            place(fr,url,W/2,1260,scale=back((k-0.5)/0.4)*pul,alpha=ease((k-0.5)/0.2))
            place(fr,c2,W/2,1450,alpha=ease((k-0.9)/0.3))
            place(fr,c3,W/2,1590,alpha=ease((k-1.3)/0.3))
        # global fade-out
        if t>T_END-0.35:
            a=(t-(T_END-0.35))/0.35; fr=Image.blend(fr,Image.new('RGBA',(W,H),NAVY+(255,)),min(a,1)*0.6)
        ff.stdin.write(fr.convert('RGB').tobytes())
    ff.stdin.close(); ff.wait()
    return dict(T_HOOK=T_HOOK,T_P0=T_P0,T_PG=T_PG,T_FULL=T_FULL,T_CTA=T_CTA,T_END=T_END)

if __name__=='__main__':
    for slug in sys.argv[1:]:
        tm=build(slug); json.dump(tm,open(f'/home/claude/shorts/out/{slug}.json','w')); print(slug,tm)
