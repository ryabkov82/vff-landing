#!/usr/bin/env python3
"""The alias build rewrites site URLs and leaves the classified exceptions."""

from __future__ import annotations

import json
import re
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

from tools.build_alias_site import (
    OLD_ORIGIN,
    NEW_ORIGIN,
    ATTRIBUTION_SNIPPET,
    REFERRAL_SNIPPET,
    VERIFICATION_BODY,
    VERIFICATION_NAME,
    build_alias_site,
    inject_scripts,
)

ROOT = Path(__file__).resolve().parents[1]
OLD = OLD_ORIGIN.decode()
NEW = NEW_ORIGIN.decode()
KEPT_MARKERS = (
    "support@vpn-for-friends.com",
    "connect.vpn-for-friends.com",
)
FORBIDDEN = (
    "https://vpn-for-friends.com",
    "http://vpn-for-friends.com",
    "//vpn-for-friends.com",
    "www.vpn-for-friends.com",
)


class _HeadParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.canonical = []
        self.hreflang = []
        self.og_url = []
        self.og_image = []
        self.json_ld = []
        self._json = False
        self._chunks = []

    def handle_starttag(self, tag, attrs):
        values = {key.lower(): value for key, value in attrs}
        if tag == "link" and values.get("rel", "").lower() == "canonical" and "href" in values:
            self.canonical.append(values["href"])
        if tag == "link" and values.get("rel", "").lower() == "alternate" and "hreflang" in values:
            self.hreflang.append((values["hreflang"].lower(), values.get("href", "")))
        if tag == "meta" and values.get("property", "").lower() == "og:url":
            self.og_url.append(values.get("content", ""))
        if tag == "meta" and values.get("property", "").lower() == "og:image":
            self.og_image.append(values.get("content", ""))
        if tag == "script" and values.get("type", "").lower() == "application/ld+json":
            self._json = True
            self._chunks = []

    def handle_endtag(self, tag):
        if tag == "script" and self._json:
            self.json_ld.append("".join(self._chunks))
            self._json = False

    def handle_data(self, data):
        if self._json:
            self._chunks.append(data)


def _walk_strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _walk_strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from _walk_strings(item)


class AliasSeoTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmpdir = tempfile.TemporaryDirectory()
        cls.output = Path(cls.tmpdir.name) / "site"
        cls.stats = build_alias_site(ROOT, cls.output)

    @classmethod
    def tearDownClass(cls):
        cls.tmpdir.cleanup()

    def test_build_rewrites_without_touching_other_bytes(self):
        self.assertGreater(self.stats["rewritten"], 0)
        self.assertGreater(self.stats["replacements"], 0)
        seen = {path.relative_to(self.output) for path in self.output.rglob("*") if path.is_file()}
        self.assertIn(Path("index.html"), seen)
        self.assertIn(Path("sitemap.xml"), seen)
        self.assertNotIn(Path("Makefile"), seen)
        self.assertNotIn(Path("tools/build_alias_site.py"), seen)
        self.assertIn(Path(VERIFICATION_NAME), seen)
        for relative in seen:
            built = (self.output / relative).read_bytes()
            if relative.name == VERIFICATION_NAME and relative.parent == Path("."):
                self.assertEqual(built, VERIFICATION_BODY)
                self.assertEqual(built, (ROOT / "tools/search-console" / VERIFICATION_NAME).read_bytes())
                continue
            source = ROOT / relative
            original = source.read_bytes()
            expected = inject_scripts(original.replace(OLD_ORIGIN, NEW_ORIGIN))
            self.assertEqual(built, expected)
            if relative.suffix.lower() == ".html" and b"</body>" in original:
                self.assertEqual(built.count(REFERRAL_SNIPPET), 1, relative)
                self.assertEqual(built.count(ATTRIBUTION_SNIPPET), 1, relative)

    def test_metadata_points_at_the_new_host_and_keeps_paths(self):
        pages = sorted(
            path for path in self.output.rglob("*.html") if path.name != VERIFICATION_NAME
        )
        self.assertGreaterEqual(len(pages), 30)
        for page in pages:
            source_text = (ROOT / page.relative_to(self.output)).read_text(encoding="utf-8")
            built_text = page.read_text(encoding="utf-8")
            source_meta = _HeadParser()
            built_meta = _HeadParser()
            source_meta.feed(source_text)
            built_meta.feed(built_text)
            self.assertEqual(
                [url.replace(OLD, NEW, 1) for url in source_meta.canonical],
                built_meta.canonical,
            )
            self._assert_moved(source_meta.canonical, built_meta.canonical)
            self.assertEqual(
                [(lang, url.replace(OLD, NEW, 1)) for lang, url in source_meta.hreflang],
                built_meta.hreflang,
            )
            for lang, _url in built_meta.hreflang:
                self.assertIn(lang, {"ru", "en", "x-default"})
            self._assert_moved(
                [url for _lang, url in source_meta.hreflang],
                [url for _lang, url in built_meta.hreflang],
            )
            self.assertEqual(
                [url.replace(OLD, NEW, 1) for url in source_meta.og_url],
                built_meta.og_url,
            )
            self._assert_moved(source_meta.og_url, built_meta.og_url)
            self.assertEqual(
                [url.replace(OLD, NEW, 1) for url in source_meta.og_image],
                built_meta.og_image,
            )
            self._assert_moved(source_meta.og_image, built_meta.og_image)
            for blob in built_meta.json_ld:
                data = json.loads(blob)
                for value in _walk_strings(data):
                    if value.startswith("http://") or value.startswith("https://"):
                        self.assertFalse(value.startswith(OLD))
                        self.assertNotIn("vpn-for-friends.com", value)

    def _assert_moved(self, source_urls, built_urls):
        for source_url, built_url in zip(source_urls, built_urls):
            if not source_url.startswith(OLD):
                self.assertEqual(built_url, source_url)
                continue
            self.assertTrue(built_url.startswith(NEW))
            self.assertEqual(built_url[len(NEW):], source_url[len(OLD):])
            self.assertNotIn(OLD, built_url)

    def test_sitemap_and_robots_use_only_the_new_host(self):
        sitemap = (self.output / "sitemap.xml").read_text(encoding="utf-8")
        source_sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
        locs = re.findall(r"<loc>([^<]+)</loc>", sitemap)
        source_locs = re.findall(r"<loc>([^<]+)</loc>", source_sitemap)
        self.assertEqual(locs, [url.replace(OLD, NEW, 1) for url in source_locs])
        self.assertGreaterEqual(len(locs), 20)
        self.assertTrue(all(url.startswith(NEW + "/") or url == NEW + "/" or url.startswith(NEW) for url in locs))
        self.assertNotIn(OLD, sitemap)
        robots = (self.output / "robots.txt").read_text(encoding="utf-8")
        self.assertIn(f"Sitemap: {NEW}/sitemap.xml", robots)
        self.assertNotIn(OLD, robots)

    def test_classified_exceptions_and_forbidden_links(self):
        for path in self.output.rglob("*"):
            if not path.is_file():
                continue
            data = path.read_bytes()
            for token in FORBIDDEN:
                self.assertNotIn(token.encode(), data, path)
            relative = path.relative_to(self.output)
            if relative == Path(VERIFICATION_NAME):
                self.assertEqual(data, VERIFICATION_BODY)
                continue
            source = ROOT / relative
            original = source.read_bytes()
            for marker in KEPT_MARKERS:
                self.assertEqual(data.count(marker.encode()), original.count(marker.encode()), path)


    def test_attribution_script_preserves_first_touch(self):
        script = (ROOT / "attribution.js").read_text(encoding="utf-8")
        self.assertIn("vff_attribution_v1", script)
        self.assertIn("30 * 24 * 60 * 60 * 1000", script)
        self.assertIn("utm_source", script)
        self.assertIn("utm_content", script)
        self.assertIn("utm_term", script)
        self.assertIn("localStorage", script)
        self.assertIn("storageOK = false", script)
        self.assertIn("connect.vpn-for-friends.com", script)
        self.assertIn("connect.friends-connect.club", script)

    def test_referral_script_uses_server_validation(self):
        script = (ROOT / "referral.js").read_text(encoding="utf-8")
        self.assertIn("/api/public/referral/check?ref=", script)
        self.assertIn("status === 'valid'", script)
        self.assertIn("verdict === null", script)
        self.assertIn("writeState(candidate, 'pending')", script)
        self.assertIn('memoryState', script)
        self.assertIn('storageOK = false', script)
        self.assertIn('return decodeState(memoryState)', script)

    def test_sources_are_not_rewritten(self):
        self.assertIn(OLD, (ROOT / "index.html").read_text(encoding="utf-8"))
        self.assertIn(OLD, (ROOT / "sitemap.xml").read_text(encoding="utf-8"))
        self.assertIn("Sitemap: https://vpn-for-friends.com/sitemap.xml", (ROOT / "robots.txt").read_text(encoding="utf-8"))
        makefile = (ROOT / "Makefile").read_text(encoding="utf-8")
        self.assertIn("--exclude tools/", makefile)
        self.assertIn("--exclude googlee4b3a31f9a174794.html", makefile)
        alias = makefile.split("deploy-alias:", 1)[1].split("\n\ndry-run-alias-reserve:", 1)[0]
        self.assertNotIn("--exclude googlee4b3a31f9a174794.html", alias)
        self.assertIn("/var/www/vff-landing/", alias)
        reserve = makefile.split("deploy-alias-reserve:", 1)[1].split("\n\ndeploy-reserve:", 1)[0]
        self.assertIn("/var/www/vff-landing/", reserve)
        self.assertIn("root@$(RESERVE_IP)", reserve)
        self.assertIn('test "$$dest" != /var/www/mysite', reserve)
        self.assertNotIn("$(RSYNC) ", reserve)
        self.assertNotIn("--delete", reserve)
        old_reserve = makefile.split("\ndeploy-reserve:", 1)[1].split("\n\ncheck:", 1)[0]
        self.assertIn("$(REMOTE_DIR)", old_reserve)
        self.assertNotIn("/var/www/vff-landing", old_reserve)


if __name__ == "__main__":
    unittest.main()
