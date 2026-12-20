"""Regression tests for the central Universal Converter article source directory."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "articles" / "content"
MANIFEST = ROOT / "TOOLING" / "guides_library" / "manifest.json"


def front_matter(path):
    raw = path.read_text(encoding="utf-8-sig")
    match = re.match(r"\A---\s*\r?\n(.*?)\r?\n---(?:\r?\n|$)", raw, re.S)
    if not match:
        raise AssertionError(f"Invalid guide front matter: {path.name}")
    return json.loads(match.group(1))


class ArticlesDirectoryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sources = sorted(CONTENT.glob("*.guide"))
        cls.manifest = json.loads(MANIFEST.read_text(encoding="utf-8-sig"))

    def test_all_existing_sources_are_centralized_and_manifest_matches(self):
        self.assertGreaterEqual(len(self.sources), 31)
        self.assertEqual(len(self.sources), len(self.manifest))
        self.assertEqual(
            {int(p.name.split("-", 1)[0]) for p in self.sources},
            set(range(1, len(self.sources) + 1)),
            "Guide source numbers must be unique and sequential.",
        )

    def test_every_source_has_a_valid_author_and_manifest_entry(self):
        source_by_number = {int(p.name.split("-", 1)[0]): front_matter(p) for p in self.sources}
        for row in self.manifest:
            with self.subTest(slug=row["slug"]):
                self.assertIn(row["number"], source_by_number)
                self.assertEqual(source_by_number[row["number"]]["slug"], row["slug"])
                self.assertEqual(source_by_number[row["number"]].get("author"), "amiin-abdi")

    def test_authoring_directories_and_initial_draft_exist(self):
        self.assertTrue((ROOT / "articles" / "README.md").is_file())
        self.assertTrue((ROOT / "articles" / "drafts" / "bearings-and-azimuths.md").is_file())
        self.assertTrue((ROOT / "articles" / "briefs" / "chemical-concentration.md").is_file())
        self.assertTrue((ROOT / "articles" / "briefs" / "weekly-publishing-plan.md").is_file())

    def test_builder_and_search_index_use_articles_content(self):
        builder = (ROOT / "TOOLING" / "guides_library" / "build_guides.py").read_text(encoding="utf-8")
        search = (ROOT / "generate_search_index.py").read_text(encoding="utf-8")
        self.assertIn('ARTICLE_CONTENT = ROOT / "articles" / "content"', builder)
        self.assertIn('root / "articles" / "content"', search)
        self.assertNotIn('HERE / "content"', builder)
        self.assertNotIn('"TOOLING" / "guides_library" / "content"', search)

    def test_legacy_source_directory_is_not_used(self):
        self.assertFalse((ROOT / "TOOLING" / "guides_library" / "content").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
