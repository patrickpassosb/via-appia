#!/usr/bin/env python3
"""
Render desktop (1280x960) and mobile (390x844) screenshots of web/index.html
using headless Chromium into docs/figures/ (required by Tokens4Humanity PR guidelines).
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB_INDEX = ROOT / "web" / "index.html"
WEB_REPLAY = ROOT / "web" / "replay.html"
FIG_DIR = ROOT / "docs" / "figures"


def shot(page: Path, out_path: Path, width: int, height: int, query: str = "") -> None:
    cmd = [
        "/usr/bin/chromium",
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--allow-file-access-from-files",
        f"--window-size={width},{height}",
        "--virtual-time-budget=4000",
        f"--screenshot={out_path}",
        f"file://{page}{query}",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0 or not out_path.exists() or out_path.stat().st_size < 10_000:
        print(proc.stderr, file=sys.stderr)
        raise RuntimeError(f"Failed rendering {out_path}")
    print(f"Rendered {out_path.relative_to(ROOT)} ({out_path.stat().st_size:,} bytes, {width}x{height})")


def main() -> int:
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    shot(WEB_INDEX, FIG_DIR / "web-desktop.png", 1280, 1580, "?lang=en")
    shot(WEB_INDEX, FIG_DIR / "web-mobile.png", 390, 1740, "?lang=pt")
    shot(WEB_REPLAY, FIG_DIR / "replay-fullscreen.png", 1280, 740, "?lang=en")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
