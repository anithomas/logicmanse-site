// Builds the admin bundle for https://admin.logicmanse.ca: the Publisher's
// Studio (with its Dashboard tab) and the scripts and styles it uses, into
// cloudflare-worker/admin/public/, which that Worker serves behind
// Cloudflare Access. See docs/ADMIN_SUBDOMAIN.md.
//
//   node scripts/build-admin.mjs
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-admin');
const pub = join(root, 'cloudflare-worker', 'admin', 'public');

rmSync(out, { recursive: true, force: true });
const astro = join(root, 'node_modules', 'astro', 'bin', 'astro.mjs');
const run = spawnSync(process.execPath, [astro, 'build', '--outDir', out], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ADMIN_BUILD: '1' },
});
if (run.status !== 0) process.exit(run.status ?? 1);

const page = join(out, 'studio', 'index.html');
if (!existsSync(page)) throw new Error('The admin build made no studio/index.html.');
const html = readFileSync(page, 'utf8');
if (!html.includes('id="dash-view"')) throw new Error('The admin build is missing the dashboard.');

rmSync(pub, { recursive: true, force: true });
mkdirSync(pub, { recursive: true });
writeFileSync(join(pub, 'index.html'), html);
cpSync(join(out, '_astro'), join(pub, '_astro'), { recursive: true });
for (const f of ['favicon.svg']) if (existsSync(join(out, f))) cpSync(join(out, f), join(pub, f));
// Nothing on this subdomain is for search engines.
writeFileSync(join(pub, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
console.log(`Admin bundle ready in ${pub}`);
