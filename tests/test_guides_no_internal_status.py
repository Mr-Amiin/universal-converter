"""Guides must never publish internal editorial or review statuses.

Offline and fast: reads the generated HTML, the guide sources and the builder.
Run: python -B -m unittest tests.test_guides_no_internal_status
"""
import importlib.util
import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILDER = ROOT / "TOOLING" / "guides_library" / "build_guides.py"
sys.dont_write_bytecode = True


def load_builder():
    spec = importlib.util.spec_from_file_location("build_guides_for_test", BUILDER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


BG = load_builder()
GUIDES = BG.load()
PUBLISHED = [g["file"] for g in GUIDES] + ["guides.html", "authors/index.html", "authors/editorial-team.html", "authors/amiin-abdi.html"]


class TestPublishedPages(unittest.TestCase):
    def test_label_absent_from_every_published_guide_page(self):
        manifest = json.loads((ROOT / "TOOLING" / "guides_library" / "manifest.json").read_text(encoding="utf-8-sig"))
        self.assertGreaterEqual(len(GUIDES), 31)
        self.assertEqual(len(GUIDES), len(manifest))
        for name in PUBLISHED:
            text = (ROOT / name).read_text(encoding="utf-8")
            self.assertNotRegex(text, r"(?i)technical review:\s*pending", name)
            plain = re.sub(r"<[^>]+>", " ", text)
            self.assertIsNone(BG.INTERNAL_STATUS.search(plain), f"{name}: {BG.INTERNAL_STATUS.search(plain)}")

    def test_no_review_disclaimer_in_publisher_block_or_bio(self):
        phrase = "not implied unless explicitly documented"
        self.assertNotIn(phrase, (ROOT / "TOOLING" / "guides_library" / "authors.json").read_text(encoding="utf-8"))
        for name in PUBLISHED:
            self.assertNotIn(phrase, (ROOT / name).read_text(encoding="utf-8"), name)

    def test_no_empty_meta_paragraph(self):
        for g in GUIDES:
            text = (ROOT / g["file"]).read_text(encoding="utf-8")
            self.assertNotRegex(text, r'<p class="gl-meta">\s*</p>', g["file"])
            self.assertIn('rel="author"', text, g["file"])           # byline kept
            self.assertIn('id="references"', text, g["file"])        # references kept
            self.assertIn('"author"', text, g["file"])               # structured data kept
            self.assertIn('"dateModified"', text, g["file"])


class TestBuilderRules(unittest.TestCase):
    def test_builder_has_no_status_literal_and_no_review_in_default_output(self):
        src = BUILDER.read_text(encoding="utf-8")
        self.assertNotIn("Independent technical review: Pending", src)
        self.assertNotIn("technical review is pending", src)
        by = {g["slug"]: g for g in GUIDES}
        page = BG.article(GUIDES[0], by)
        self.assertNotIn("technical review", re.sub(r"<[^>]+>", " ", page.split('<div class="gl-content">')[0]).lower())

    def test_guard_matches_statuses_and_not_honest_statements(self):
        for bad in ("Independent technical review: Pending", "agronomist verification pending", "Review status: awaiting verification",
                    "Pending review", "review is pending", "Not yet reviewed"):
            self.assertIsNotNone(BG.INTERNAL_STATUS.search(bad), bad)
        for ok in ("they are not an independent technical review", "No agronomist has verified this guide's method",
                   "A reviewer is named on an article only when that person has actually reviewed it",
                   "pending approval of the loan"):
            self.assertIsNone(BG.INTERNAL_STATUS.search(ok), ok)

    def test_reviewer_line_requires_evidence_and_is_otherwise_absent(self):
        by = {g["slug"]: g for g in GUIDES}
        g = dict(GUIDES[0])
        meta = " ".join(re.findall(r'<p class="gl-meta">(.*?)</p>', BG.article(g, by), re.S))
        self.assertNotIn("review", meta.lower())
        self.assertTrue(all("reviewer" not in x for x in GUIDES), "no guide may claim a review without a recorded, evidenced reviewer")

    def test_front_matter_review_status_keys_rejected(self):
        for g in GUIDES:
            for key in g:
                if BG.FORBIDDEN_FRONT_MATTER.search(key):
                    self.assertIn(key, BG.ALLOWED_FRONT_MATTER_REVIEW_KEYS | {"sources"}, g["slug"])


if __name__ == "__main__":
    unittest.main()
