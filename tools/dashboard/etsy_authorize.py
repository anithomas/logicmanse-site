#!/usr/bin/env python3
"""One-time Etsy sign-in for the dashboard's live-numbers Worker.

Run this on your own computer, from the repository root, after creating an
Etsy app at https://www.etsy.com/developers/your-apps with this callback URL:

    http://localhost:3003/callback

    uv run tools/dashboard/etsy_authorize.py

It opens Etsy's own consent page in your browser, where you press Allow.
Then it saves the long-lived Etsy sign-in straight into the Worker's
secrets with `npx wrangler secret put ETSY_REFRESH_TOKEN`, so the token is
never shown on screen, written to a file, or sent anywhere else. It prints
your shop's number for ETSY_SHOP_ID in wrangler.toml (not a secret).

Read-only access is asked for: transactions_r (orders) and shops_r.
Standard library only.
"""
from __future__ import annotations

import base64
import getpass
import hashlib
import http.server
import json
import secrets
import subprocess
import sys
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

REDIRECT = "http://localhost:3003/callback"
SCOPES = "transactions_r shops_r"
WORKER_DIR = Path(__file__).resolve().parents[2] / "cloudflare-worker" / "dashboard-stats"


def b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def wait_for_code(state: str) -> str:
    result: dict[str, str] = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 (http.server's name)
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            ok = q.get("state", [""])[0] == state and "code" in q
            if ok:
                result["code"] = q["code"][0]
            self.send_response(200 if ok else 400)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(("Done. You can close this tab." if ok else "That sign-in did not match. Run the script again.").encode())

        def log_message(self, *_):
            pass

    with http.server.HTTPServer(("127.0.0.1", 3003), Handler) as srv:
        while "code" not in result:
            srv.handle_request()
    return result["code"]


def post_form(url: str, data: dict[str, str]) -> dict:
    req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode(), headers={"Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main() -> None:
    keystring = input("Etsy app keystring: ").strip()
    shared = getpass.getpass("Etsy app shared secret (not shown): ").strip()
    if not keystring or not shared:
        sys.exit("Both the keystring and the shared secret are needed.")

    verifier = b64url(secrets.token_bytes(48))
    challenge = b64url(hashlib.sha256(verifier.encode()).digest())
    state = b64url(secrets.token_bytes(16))
    url = "https://www.etsy.com/oauth/connect?" + urllib.parse.urlencode({
        "response_type": "code",
        "client_id": keystring,
        "redirect_uri": REDIRECT,
        "scope": SCOPES,
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    })
    print("\nOpening Etsy in your browser. Check the address is www.etsy.com, then press Allow.")
    webbrowser.open(url)
    code = wait_for_code(state)

    tokens = post_form("https://api.etsy.com/v3/public/oauth/token", {
        "grant_type": "authorization_code",
        "client_id": keystring,
        "redirect_uri": REDIRECT,
        "code": code,
        "code_verifier": verifier,
    })
    access, refresh = tokens["access_token"], tokens["refresh_token"]

    # Etsy access tokens start with the user's id.
    user_id = access.split(".", 1)[0]
    req = urllib.request.Request(
        f"https://openapi.etsy.com/v3/application/users/{user_id}/shops",
        headers={"x-api-key": f"{keystring}:{shared}", "Authorization": f"Bearer {access}"},
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        shop = json.load(r)
    shop_id = shop.get("shop_id") or (shop.get("results") or [{}])[0].get("shop_id")

    print("\nSaving the Etsy sign-in into the Worker's secrets…")
    done = subprocess.run(
        ["npx", "wrangler", "secret", "put", "ETSY_REFRESH_TOKEN"],
        cwd=WORKER_DIR, input=refresh, text=True, shell=sys.platform == "win32",
    )
    if done.returncode != 0:
        sys.exit("wrangler could not save it. Run `npx wrangler login` in cloudflare-worker/dashboard-stats, then run this script again.")
    print(f"\nSaved. Put this in wrangler.toml as ETSY_SHOP_ID: {shop_id}")


if __name__ == "__main__":
    main()
