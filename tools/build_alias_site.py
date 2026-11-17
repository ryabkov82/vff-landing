#!/usr/bin/env python3
"""Build the vff.friends-connect.com tree from the current landing sources.

The source tree is only read. SEO output goes to a separate directory.

Classified replacements: the exact origin https://vpn-for-friends.com in
canonical, hreflang, Open Graph, JSON-LD, sitemap, robots and other absolute
site URLs. The path, query and fragment stay as they are.

Left unchanged: support@vpn-for-friends.com, visible text that names the old
hostname, and connect.vpn-for-friends.com account checks.
"""

from __future__ import annotations

import argparse
import os
import shutil
from pathlib import Path

OLD_ORIGIN = b"https://vpn-for-friends.com"
NEW_ORIGIN = b"https://vff.friends-connect.com"
TEXT_SUFFIXES = {".html", ".xml", ".txt"}
SKIP_DIRS = {".git", ".github", "build", "tests", "tools"}
SKIP_FILES = {"Makefile", "README.md", ".gitignore"}


def rewrite_bytes(data: bytes) -> bytes:
    if OLD_ORIGIN not in data:
        return data
    return data.replace(OLD_ORIGIN, NEW_ORIGIN)


def build_alias_site(source: Path, output: Path) -> dict:
    source = source.resolve()
    output = output.resolve()
    _require_safe_output(source, output)
    if output.exists():
        shutil.rmtree(output)

    copied = 0
    rewritten = 0
    replacements = 0
    for dirpath, dirnames, filenames in os.walk(source):
        current = Path(dirpath)
        dirnames[:] = sorted(name for name in dirnames if name not in SKIP_DIRS)
        relative_dir = current.relative_to(source)
        for name in sorted(filenames):
            if name in SKIP_FILES or name in {".DS_Store", ".gitignore"}:
                continue
            src = current / name
            if not src.is_file():
                continue
            data = src.read_bytes()
            if src.suffix.lower() in TEXT_SUFFIXES:
                count = data.count(OLD_ORIGIN)
                updated = rewrite_bytes(data)
                if count:
                    rewritten += 1
                    replacements += count
                data = updated
            elif OLD_ORIGIN in data:
                raise SystemExit(f"old origin is outside a text page: {src}")
            dest = output / relative_dir / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            copied += 1
    if copied == 0:
        raise SystemExit(f"no site files found in {source}")
    return {
        "copied": copied,
        "rewritten": rewritten,
        "replacements": replacements,
        "output": output,
    }


def _require_safe_output(source: Path, output: Path) -> None:
    if output == source:
        raise SystemExit("refusing to write the alias tree over the source tree")
    try:
        relative = output.relative_to(source)
    except ValueError:
        return
    if not relative.parts or relative.parts[0] != "build":
        raise SystemExit(f"alias output inside the source tree must stay under build/: {output}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "build" / "vff.friends-connect.com",
    )
    args = parser.parse_args()
    stats = build_alias_site(args.source, args.output)
    print(
        f"copied={stats['copied']} rewritten={stats['rewritten']} "
        f"replacements={stats['replacements']} output={stats['output']}"
    )


if __name__ == "__main__":
    main()
