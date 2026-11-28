// Frame renderer for the promo scenes (tools/promo-*/render.html) with no npm dependencies.
// Same job as each folder's render.cjs (which needs Playwright), but it drives an installed
// Chrome or Edge over the DevTools protocol using Node's built-in WebSocket (Node 22+).
//
//   node tools/render-cdp.mjs <render.html> <startFrame> <endFrame> <outDir> [fps]
//
// Writes <outDir>/00000.jpg ... one JPEG per frame at 1920x1080.
// Run several copies on different frame ranges to use more CPU cores.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const [html, a, b, out, fpsArg] = process.argv.slice(2);
const fps = +(fpsArg || 30);
const CHROMES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const exe = process.env.CHROME || CHROMES.find(existsSync);
const port = 9300 + Math.floor(Math.random() * 600);
const profile = mkdtempSync(join(tmpdir(), 'cdp-'));
const proc = spawn(exe, [`--remote-debugging-port=${port}`, '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--hide-scrollbars', '--force-device-scale-factor=1', `--user-data-dir=${profile}`,
  '--window-size=1920,1080', 'about:blank'], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let targets;
for (let i = 0; i < 600; i++) {   // up to 60 s: Chrome starts slowly when several renderers run at once
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some(t => t.type === 'page')) break; } catch {}
  await sleep(100);
}
if (!targets) { console.error('Chrome did not start'); proc.kill(); process.exit(1); }
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  if (m.method === 'Runtime.exceptionThrown') console.error('PAGEERROR', m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: pathToFileURL(resolve(html)).href });
for (let i = 0; i < 300 && !(await evaluate('window.READY === true').catch(() => false)); i++) await sleep(100);
await evaluate('Promise.all([...document.images].map(i => i.decode().catch(() => {}))).then(() => true)');
mkdirSync(out, { recursive: true });
for (let f = +a; f <= +b; f++) {
  await evaluate(`(async () => { await window.renderAt(${f / fps}); return true; })()`);
  const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 93, clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 1 } });
  writeFileSync(join(out, String(f).padStart(5, '0') + '.jpg'), Buffer.from(data, 'base64'));
}
ws.close(); proc.kill();
console.log(`rendered ${+b - +a + 1} frames to ${out}`);
