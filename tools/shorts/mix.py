import json,subprocess,sys
from cfg import BOOKS
for slug in sys.argv[1:]:
    tm=json.load(open(f'out/{slug}.json')); D=tm['T_END']
    ev=[('whoosh',0.25,0.8),('sparkle',0.7,0.6)]+[('whoosh',tm['T_P0']+i*tm['T_PG'],0.9) for i in range(round((tm['T_FULL']-tm['T_P0'])/tm['T_PG']))]
    ev+=[('riser',tm['T_FULL']-1.75,0.55),('whoosh',tm['T_FULL'],0.7),('whoosh',tm['T_CTA'],0.8),('sparkle',tm['T_CTA']+0.5,0.8)]
    if BOOKS[slug]['music']=='music':
        bed=['-stream_loop','-1','-i','music.wav']; bedf=f"[0:a]atrim=0:{D},volume=0.32,afade=t=in:d=0.3,afade=t=out:st={D-1.2}:d=1.2[bed]"
    else:
        expr="0.10*(sin(2*PI*220*t)+0.8*sin(2*PI*277.18*t)+0.7*sin(2*PI*329.63*t)+0.5*sin(2*PI*110*t))*(0.75+0.25*sin(2*PI*0.25*t))"
        bed=['-f','lavfi','-i',f"aevalsrc='{expr}':s=48000:d={D}"]
        bedf=f"[0:a]lowpass=f=1200,aecho=0.8:0.7:120|240:0.3|0.2,volume=0.9,afade=t=in:d=0.8,afade=t=out:st={D-1.5}:d=1.5[bed]"
    ins=bed+['-i',f'out/{slug}-silent.mp4']
    parts=[bedf]; labels=['[bed]']
    for k,(n,t,v) in enumerate(ev):
        ins+=['-i',f'{n}.wav']; idx=k+2
        parts.append(f"[{idx}:a]volume={v},adelay={int(t*1000)}|{int(t*1000)}[e{k}]"); labels.append(f'[e{k}]')
    parts.append(''.join(labels)+f"amix=inputs={len(labels)}:normalize=0,alimiter=limit=0.9,atrim=0:{D}[a]")
    cmd=['ffmpeg','-v','error','-y']+ins+['-filter_complex',';'.join(parts),'-map','1:v','-map','[a]','-c:v','copy','-c:a','aac','-b:a','160k','-ac','2','-ar','48000','-shortest','-movflags','+faststart',f'out/{slug}.mp4']
    subprocess.run(cmd,check=True); print('mixed',slug)
