#!/usr/bin/env python3
"""Build the studio dashboard's social.json from three Metricool answers.

The Publisher's Studio dashboard reads social numbers from a snapshot file
that the admin loads in the studio (Dashboard tab -> Load numbers). This
script turns the raw answers of Metricool's getAnalyticsDataByMetrics into
that file. Standard library only:

    uv run tools/dashboard/build_social_snapshot.py \
        --followers followers.json --posts posts.json --youtube youtube.json \
        --out social.json

The three inputs are the answers for these metric lists (brand 7582300),
over the same period, ideally the last 90 days:

    followers: IGEV01 FBEV17 TKEV07 YTEV01 PIEV09 PIEV06
    posts:     BSPO01 BSPO02 BSPO03 BSPO05 BSPO06 BSPO07 BSPO09
    youtube:   YTEV02

The output holds business numbers. Keep it out of this public repository
(social.json and *.snapshot.json are git-ignored).
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

FOLLOWER_NAMES = {
    "IGEV01": "instagramFollowers",
    "FBEV17": "facebookFollowers",
    "TKEV07": "tiktokFollowers",
    "YTEV01": "youtubeSubscribers",
    "PIEV09": "pinterestFollowers",
    "PIEV06": "pinterestOutboundClicks",
}
NETWORK_NAMES = {"TIKTOK": "TikTok", "YOUTUBE": "YouTube"}


def load_answer(path: Path) -> dict:
    """Reads an answer saved as-is, or wrapped as [{"type": "text", "text": ...}]."""
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, list) and data and isinstance(data[0], dict) and "text" in data[0]:
        data = json.loads(data[0]["text"])
    if not isinstance(data, dict) or not isinstance(data.get("rows"), list):
        sys.exit(f"{path}: not a Metricool answer (no 'rows' list).")
    return data


def columns(answer: dict) -> list[str]:
    headers = answer.get("headers") or []
    return list(headers[0].get("columns", [])) if headers else []


def num(v):
    if v is None or v == "":
        return None
    try:
        return float(v) if "." in str(v) and float(v) != int(float(v)) else int(float(v))
    except (TypeError, ValueError):
        return None


def ymd(stamp) -> str:
    s = str(stamp or "")
    return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"


def title(s: str) -> str:
    s = s or ""
    return s[:1] + s[1:].lower()


def build(followers: dict, posts: dict, youtube: dict) -> dict:
    cols = columns(followers)
    ids = [c for c in cols if c != "evdate"] or list(FOLLOWER_NAMES)
    daily = []
    for r in followers["rows"]:
        row = {"date": ymd(r[len(ids)])}
        for i, mid in enumerate(ids):
            if mid in FOLLOWER_NAMES:
                row[FOLLOWER_NAMES[mid]] = num(r[i])
        daily.append(row)
    daily.sort(key=lambda r: r["date"])

    post_rows = []
    for r in posts["rows"]:
        network, when, link, text, impressions, interactions, fmt = (list(r) + [None] * 7)[:7]
        post_rows.append({
            "date": ymd(when),
            "network": NETWORK_NAMES.get(network, title(network or "")),
            "format": title(fmt or ""),
            "impressions": num(impressions) or 0,
            "interactions": num(interactions) or 0,
            "link": link or "",
            "text": (text or "")[:300],
        })

    yt = sorted(({"date": ymd(r[1]), "views": num(r[0]) or 0} for r in youtube["rows"]), key=lambda r: r["date"])

    dates = [r["date"] for r in daily] + [r["date"] for r in post_rows] + [r["date"] for r in yt]
    span = f"{min(dates)} to {max(dates)}" if dates else "no days"
    read = datetime.now(timezone.utc).strftime("%d %b %Y")
    return {
        "kind": "social",
        "meta": [{"label": "Source", "value": f"Metricool, brand 7582300, {span}, read {read}."}],
        "daily": daily,
        "posts": post_rows,
        "youtube": yt,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--followers", type=Path, required=True)
    ap.add_argument("--posts", type=Path, required=True)
    ap.add_argument("--youtube", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    snap = build(load_answer(a.followers), load_answer(a.posts), load_answer(a.youtube))
    a.out.write_text(json.dumps(snap, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Wrote {a.out}: {len(snap['daily'])} days, {len(snap['posts'])} posts, {len(snap['youtube'])} YouTube days.")


if __name__ == "__main__":
    main()
