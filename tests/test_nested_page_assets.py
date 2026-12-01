"""
Regression test for nested converter pages that load shared root resources through relative paths.

Background: digital/gb-to-mb/index.html is two directories deep, but its <script>, <link>, <img> and footer links used the
one-level prefix "../" (copied from /gb-to-mb/index.html). They resolved to /digital/app.js, /digital/styles.css, etc., which do
not exist, so the page had no application code, no stylesheet and no converter.

From the repo root:

    python -m unittest tests.test_nested_page_assets -v

Static test: standard library only, no browser, no network, no new dependency.
"""
import posixpath
import re
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = "digital/gb-to-mb/index.html"
CANONICAL = "https://theuniversalconverter.com/gb-to-mb/"

# Shared resources that live in the repo root and that this page must load from there.
SHARED_SCRIPTS = ["app.js", "adsense-config.js", "adsense.js", "analytics-config.js"]
SHARED_STYLES = ["styles.css"]
# Converter markup that app.js binds to on page load.
CONVERTER_IDS = ["fromValue", "fromUnit", "toUnit", "toValue", "swapButton", "copyButton"]


class _Refs(HTMLParser):
    """Collects local resource references (src/href) with the tag that carries them."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.refs = []  # (tag, attr, value, attrs-dict)
        self.canonical = None
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a.get("href")
        for attr in ("src", "href"):
            if tag in ("script", "link", "img", "a") and a.get(attr):
                self.refs.append((tag, attr, a[attr], a))


def _is_local(value):
    v = value.strip()
    return not (
        v == ""
        or v.startswith(("#", "//", "mailto:", "tel:", "data:", "javascript:"))
        or re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", v)
    )


def parse(html):
    p = _Refs()
    p.feed(html)
    return p


def resolve(page_rel, ref):
    """Repo-relative path a browser would request for `ref` from the page at `page_rel` (URL directory = page directory)."""
    ref = ref.split("#", 1)[0].split("?", 1)[0]
    if ref.startswith("/"):
        out = posixpath.normpath(ref.lstrip("/"))
    else:
        out = posixpath.normpath(posixpath.join(posixpath.dirname(page_rel), ref))
    return out


def exists(path_rel, ref):
    """A file, or a directory whose index.html exists (for links ending in '/')."""
    if path_rel.startswith(".."):
        return False
    target = ROOT / path_rel
    if ref.split("#", 1)[0].split("?", 1)[0].endswith("/") or target.is_dir():
        return (target / "index.html").is_file()
    return target.is_file()


def missing_local_refs(html, page_rel):
    """List of (tag, ref, resolved) for relative/local resource references that do not exist on disk."""
    bad = []
    for tag, _attr, value, _a in parse(html).refs:
        # Script/stylesheet/image references are always checked. Anchors are checked only when relative: that is the bug
        # class under test; root-absolute links (e.g. /length/) are site-wide navigation and not a relative-path concern.
        if _is_local(value) and (tag != "a" or not value.startswith("/")):
            res = resolve(page_rel, value)
            if not exists(res, value):
                bad.append((tag, value, res))
    return bad


class NestedPageAssets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / TARGET).read_text(encoding="utf-8")
        cls.parsed = parse(cls.html)

    # --- the detector itself must catch the original bug (synthetic input, not the repo file) ---
    def test_detector_catches_one_level_prefix_on_a_two_level_page(self):
        broken = '<link rel="stylesheet" href="../styles.css"><script src="../app.js" defer></script>'
        bad = missing_local_refs(broken, TARGET)
        self.assertEqual(
            sorted(r for _t, _v, r in bad),
            ["digital/app.js", "digital/styles.css"],
            "detector failed to flag ../app.js and ../styles.css on a page two directories deep",
        )
        fixed = '<link rel="stylesheet" href="../../styles.css"><script src="../../app.js" defer></script>'
        self.assertEqual(missing_local_refs(fixed, TARGET), [])

    # --- the real page ---
    def test_target_page_exists(self):
        self.assertTrue((ROOT / TARGET).is_file(), TARGET)

    def test_every_local_resource_and_link_resolves(self):
        bad = missing_local_refs(self.html, TARGET)
        self.assertEqual(bad, [], "unresolvable local references on %s: %r" % (TARGET, bad))

    def test_shared_scripts_resolve_to_root_files(self):
        srcs = {resolve(TARGET, v) for t, a, v, _ in self.parsed.refs if t == "script" and a == "src" and _is_local(v)}
        for name in SHARED_SCRIPTS:
            self.assertIn(name, srcs, "%s must load root %s (resolved script paths: %s)" % (TARGET, name, sorted(srcs)))
            self.assertTrue((ROOT / name).is_file(), "root %s is missing" % name)

    def test_shared_stylesheet_resolves_to_root_file(self):
        hrefs = {
            resolve(TARGET, v)
            for t, a, v, at in self.parsed.refs
            if t == "link" and a == "href" and at.get("rel") == "stylesheet" and _is_local(v)
        }
        for name in SHARED_STYLES:
            self.assertIn(name, hrefs, "%s must load root %s (resolved stylesheet paths: %s)" % (TARGET, name, sorted(hrefs)))
            self.assertTrue((ROOT / name).is_file(), "root %s is missing" % name)

    def test_application_script_loaded_exactly_once_and_deferred(self):
        apps = [at for t, a, v, at in self.parsed.refs if t == "script" and a == "src" and resolve(TARGET, v) == "app.js"]
        self.assertEqual(len(apps), 1, "app.js must be included exactly once")
        self.assertIn("defer", apps[0], "app.js must stay deferred so the converter markup exists when it runs")

    def test_application_initialization_hooks_remain_available(self):
        app_js = (ROOT / "app.js").read_text(encoding="utf-8")
        for cid in CONVERTER_IDS:
            self.assertIn(cid, self.parsed.ids, "converter element #%s missing from %s" % (cid, TARGET))
            self.assertIn('"%s"' % cid, app_js, "app.js no longer references #%s" % cid)
        self.assertIn("uc-language", app_js, "app.js no longer uses the uc-language storage key")

    def test_canonical_unchanged(self):
        self.assertEqual(self.parsed.canonical, CANONICAL)


if __name__ == "__main__":
    unittest.main()
