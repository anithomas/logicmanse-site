# Super Leia to the Rescue! promo (motion graphics)

Same pipeline as `../promo-kindergarten` (engine, captions, SFX), different scenes.

1. `python3 prep_art.py <repo-root>` — crops the coloured interior pages from the Etsy slideshow, the Leia avatar from the cover, and a real QR code (to https://www.logicmanse.ca/LeiaColoringBook/).
2. Narration (ElevenLabs "Marie – Young and Optimistic", eleven_v4) and music (eleven_music_v2) were generated in ElevenLabs; word timings from Scribe are in `captions.json` (already shifted +2.3 s for the hook).
3. `python3 make_captions.py` → `captions.js`, `captions.srt`, `captions.vtt`. `python3 assemble.py` → `scene.js` (shared engine from the Kindergarten build + `builders.js`).
4. Render with `node render.cjs <start> <end> <outdir>` (30 fps, 1272 frames), `node cues.cjs > cues.json`, `python3 build_audio.py cues.json sfx.wav`, then mix: narration delayed 2.3 s, music ducked under it, SFX at 0.6, loudnorm + limiter, 48 kHz stereo, H.264 crf 26.

## Re-render without Playwright (28 Nov 2026)
`node tools/render-cdp.mjs tools/promo-leia-coloring/render.html <start> <end> <outdir>` renders the same frames with an installed Chrome or Edge (no npm install). Run 2-5 copies on different frame ranges in parallel. For a cover or text change only, the timing does not change, so the audio can be copied from the previous MP4: `ffmpeg -framerate 30 -i frames/%05d.jpg -i <previous>.mp4 -map 0:v -map 1:a -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p -c:a copy -movflags +faststart -shortest <new>.mp4`.
- `hero_square.py`: the silent 720x720 loop on the product page (`promo-video.mp4` + `video-poster.jpg`), built from the book PDFs.
