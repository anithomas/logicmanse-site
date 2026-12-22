#!/usr/bin/env python3
"""Broken-link checker for the built site (stdlib only, no installs).

Usage:  npm run build && python3 tools/check-links.py [dist]

Checks every href/src/srcset/poster in dist/**/*.html:
  - internal paths must resolve to a file in dist/
  - external URLs must answer 2xx/3xx
  - discord.gg invites are checked against Discord's API, because the
    invite page itself returns 200 even after an invite has expired
Hosts that block automated requests (Etsy, Facebook, Instagram, TikTok)
are reported as "unverifiable", not failures — check those by hand.
Exits 1 if anything is broken, so CI fails loudly.
"""
from __future__ import annotations

import concurrent.futures
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser

SITE_ORIGIN = 'https://www.logicmanse.ca'
URL_ATTRS = {'href', 'src', 'srcset', 'poster', 'action'}
SKIP_SCHEMES = ('#', 'mailto:', 'tel:', 'data:', 'javascript:', 'blob:')
SKIP_REL = {'preconnect', 'dns-prefetch'}
# Bot walls: they return 403/400/429 or a login redirect to any script.
UNVERIFIABLE_HOSTS = ('etsy.com', 'facebook.com', 'instagram.com', 'tiktok.com')
# These let requests from GitHub's servers time out. Only a timeout is excused:
# a 404 from them still counts as broken.
TIMEOUT_HOSTS = ('canada.ca',)
# Transient statuses: rate limits / bot checks, not proof a page is gone.
SOFT_STATUSES = {429, 503}
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/124.0 Safari/537.36')


class LinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.urls: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k: v for k, v in attrs if v}
        if tag == 'link' and SKIP_REL & set(a.get('rel', '').split()):
            return
        for k in URL_ATTRS & a.keys():
            v = html.unescape(a[k]).strip()
            if k == 'srcset':
                self.urls += [c.strip().split()[0] for c in v.split(',') if c.strip()]
            else:
                self.urls.append(v)


def collect(root: str) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
    internal: dict[str, set[str]] = {}
    external: dict[str, set[str]] = {}
    for d, _, files in os.walk(root):
        for f in files:
            if not f.endswith('.html'):
                continue
            path = os.path.join(d, f)
            page = '/' + os.path.relpath(path, root).replace(os.sep, '/')
            p = LinkParser()
            with open(path, encoding='utf-8', errors='replace') as fh:
                p.feed(fh.read())
            for u in p.urls:
                if not u or u.startswith(SKIP_SCHEMES):
                    continue
                if u.startswith(SITE_ORIGIN):
                    u = u[len(SITE_ORIGIN):] or '/'
                if u.startswith('//'):
                    u = 'https:' + u
                if re.match(r'^[a-z][a-z0-9+.-]*:', u, re.I):
                    external.setdefault(u, set()).add(page)
                else:
                    full = urllib.parse.urljoin(page, u).split('#')[0].split('?')[0]
                    internal.setdefault(urllib.parse.unquote(full), set()).add(page)
    return internal, external


def internal_ok(root: str, url: str) -> bool:
    f = os.path.join(root, url.lstrip('/'))
    return any(os.path.isfile(c) for c in (f, os.path.join(f, 'index.html'), f + '.html'))


def fetch(url: str, method: str = 'GET') -> int:
    req = urllib.request.Request(url, method=method, headers={
        'User-Agent': UA, 'Accept': 'text/html,*/*;q=0.8', 'Accept-Language': 'en-CA,en;q=0.9'})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def check_external(url: str) -> tuple[str, str]:
    """Return (verdict, detail); verdict is ok | broken | unverifiable."""
    host = urllib.parse.urlsplit(url).hostname or ''
    if host.endswith(UNVERIFIABLE_HOSTS):
        return 'unverifiable', 'host blocks automated checks'
    m = re.match(r'https://(?:www\.)?discord(?:\.gg|(?:app)?\.com/invite)/([\w-]+)', url)
    if m:
        api = f'https://discord.com/api/v9/invites/{m.group(1)}'
        try:
            with urllib.request.urlopen(urllib.request.Request(api, headers={'User-Agent': UA}), timeout=25) as r:
                data = json.load(r)
            return 'ok', f"invite valid ({data.get('guild', {}).get('name', '?')})"
        except urllib.error.HTTPError as e:
            return 'broken', f'Discord invite invalid or expired (API {e.code})'
    last: int | str = ''
    for attempt in range(3):
        try:
            last = fetch(url)
        except Exception as e:  # DNS, TLS, timeout
            last = type(e).__name__
        if isinstance(last, int) and 200 <= last < 400:
            return 'ok', str(last)
        if isinstance(last, int) and last not in SOFT_STATUSES and last != 403:
            break
        time.sleep(2 * (attempt + 1))
    if last in SOFT_STATUSES:
        return 'unverifiable', f'{last} (rate-limited / bot check)'
    if last == 'TimeoutError' and host.endswith(TIMEOUT_HOSTS):
        return 'unverifiable', 'timed out; host ignores automated checks'
    return 'broken', str(last)


def main() -> int:
    root = sys.argv[1] if len(sys.argv) > 1 else 'dist'
    if not os.path.isdir(root):
        print(f'{root}/ not found — run `npm run build` first.', file=sys.stderr)
        return 2
    internal, external = collect(root)
    broken = 0
    for url, pages in sorted(internal.items()):
        if not internal_ok(root, url):
            broken += 1
            print(f'BROKEN  {url}  (internal)  on {", ".join(sorted(pages)[:3])}')
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        results = dict(zip(external, ex.map(check_external, external)))
    for url in sorted(results):
        verdict, detail = results[url]
        pages = ', '.join(sorted(external[url])[:3])
        if verdict == 'broken':
            broken += 1
            print(f'BROKEN  {url}  ({detail})  on {pages}')
        elif verdict == 'unverifiable':
            print(f'SKIPPED {url}  ({detail})')
    print(f'\n{len(internal)} internal + {len(external)} external links checked, {broken} broken.')
    return 1 if broken else 0


if __name__ == '__main__':
    sys.exit(main())
