#!/usr/bin/env python3
"""Regression tests for the Amiin Abdi guide-author attribution migration."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "articles/content"
AUTHOR_ID = "amiin-abdi"
AUTHOR_NAME = "Amiin Abdi"
PUBLISHER_ID = "editorial-team"
PUBLISHER_NAME = "Universal Converter"
PROFILE = "/authors/amiin-abdi.html"


def load_front_matter(path):
    raw = path.read_text(encoding="utf-8-sig")
    match = re.match(r"\A---\s*\r?\n(.*?)\r?\n---(?:\r?\n|$)", raw, re.S)
    if not match:
        raise AssertionError(f"Invalid front matter: {path.name}")
    return json.loads(match.group(1))


def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)


def is_primary_article_node(node, expected_url):
    typ = node.get("@type")
    types = typ if isinstance(typ, list) else [typ]
    names = {x.rsplit("/", 1)[-1].rsplit("#", 1)[-1] for x in types if isinstance(x, str)}
    article_type = any(x in {"Article", "TechArticle", "NewsArticle", "ScholarlyArticle", "BlogPosting", "Report"} or x.endswith("Article") for x in names)
    if not article_type:
        return False
    urls = set()
    for value in (node.get("url"), node.get("mainEntityOfPage")):
        if isinstance(value, str):
            urls.add(value)
        elif isinstance(value, dict):
            urls.update(x for x in (value.get("@id"), value.get("url")) if isinstance(x, str))
        elif isinstance(value, list):
            for item in value:
                if isinstance(item, str):
                    urls.add(item)
                elif isinstance(item, dict):
                    urls.update(x for x in (item.get("@id"), item.get("url")) if isinstance(x, str))
    return expected_url in urls


class GuideAuthorAttributionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sources = sorted(CONTENT.glob("*.guide"))
        cls.manifest = json.loads((ROOT / "TOOLING/guides_library/manifest.json").read_text(encoding="utf-8-sig"))
        cls.authors = json.loads((ROOT / "TOOLING/guides_library/authors.json").read_text(encoding="utf-8-sig"))

    def test_primary_article_selector_accepts_article_and_techarticle(self):
        url = "https://theuniversalconverter.com/irrigation-calculations-guide.html"
        self.assertTrue(is_primary_article_node({"@type": "Article", "url": url}, url))
        self.assertTrue(is_primary_article_node({"@type": "TechArticle", "mainEntityOfPage": url}, url))
        self.assertTrue(is_primary_article_node({"@type": ["Article", "TechArticle"], "url": url}, url))
        self.assertTrue(is_primary_article_node({"@type": "https://schema.org/TechArticle", "url": url}, url))
        self.assertFalse(is_primary_article_node({"@type": "BreadcrumbList", "url": url}, url))
        self.assertFalse(is_primary_article_node({"@type": "Article", "url": "https://theuniversalconverter.com/another.html"}, url))

    def test_all_31_sources_and_manifest_records_name_amiin(self):
        self.assertGreaterEqual(len(self.sources), 31)
        self.assertEqual(len(self.manifest), len(self.sources))
        self.assertTrue(all(load_front_matter(p).get("author") == AUTHOR_ID for p in self.sources))
        self.assertTrue(all(row.get("author") == AUTHOR_ID for row in self.manifest))

    def test_author_registry_keeps_publisher_and_adds_person(self):
        self.assertEqual(self.authors[PUBLISHER_ID]["type"], "Organization")
        self.assertEqual(self.authors[PUBLISHER_ID]["name"], PUBLISHER_NAME)
        self.assertEqual(self.authors[AUTHOR_ID]["type"], "Person")
        self.assertEqual(self.authors[AUTHOR_ID]["name"], AUTHOR_NAME)

    def test_all_articles_have_person_author_and_org_publisher(self):
        for row in self.manifest:
            with self.subTest(page=row["file"]):
                doc = (ROOT / row["file"]).read_text(encoding="utf-8-sig")
                self.assertEqual(doc.count(f'<a href="{PROFILE}" rel="author">{AUTHOR_NAME}</a>'), 1)
                self.assertIn('aria-label="About the author"', doc)
                self.assertIn('Published by <a href="/authors/editorial-team.html">Universal Converter</a>', doc)
                scripts = re.findall(r'<script\b[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', doc, re.I | re.S)
                articles = []
                for script in scripts:
                    try:
                        data = json.loads(script)
                    except ValueError:
                        continue
                    expected_url = "https://theuniversalconverter.com/" + row["file"]
                    articles.extend(x for x in walk(data) if is_primary_article_node(x, expected_url))
                self.assertEqual(len(articles), 1)
                self.assertEqual(articles[0]["author"].get("@type"), "Person")
                self.assertEqual(articles[0]["author"].get("name"), AUTHOR_NAME)
                self.assertEqual(articles[0]["author"].get("url"), "https://theuniversalconverter.com" + PROFILE)
                self.assertEqual(articles[0]["publisher"].get("@type"), "Organization")
                self.assertEqual(articles[0]["publisher"].get("name"), PUBLISHER_NAME)
                if row["file"] == "irrigation-calculations-guide.html":
                    self.assertEqual(articles[0].get("@type"), "TechArticle")

    def test_knowledge_centre_cards_name_amiin(self):
        doc = (ROOT / "guides.html").read_text(encoding="utf-8-sig")
        blocks = re.findall(r'<div class="guide-card-meta">(.*?)</div>', doc, re.S)
        self.assertEqual(len(blocks), 42)
        self.assertTrue(all(re.search(r'<span>Amiin Abdi</span>\s*$', b) for b in blocks))

    def test_author_profile_and_directory(self):
        profile = ROOT / "authors/amiin-abdi.html"
        self.assertTrue(profile.is_file())
        doc = profile.read_text(encoding="utf-8-sig")
        self.assertIn("Amiin Abdi", doc)
        self.assertIn(f"Authored guides ({len(self.manifest)})", doc)
        scripts = re.findall(r'<script\b[^>]*type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', doc, re.I | re.S)
        profile_nodes = []
        for script in scripts:
            try:
                data = json.loads(script)
            except ValueError:
                continue
            profile_nodes.extend(x for x in walk(data) if x.get("@type") == "ProfilePage")
        self.assertTrue(any(x.get("mainEntity", {}).get("@type") == "Person" and
                            x.get("mainEntity", {}).get("name") == AUTHOR_NAME for x in profile_nodes))
        directory = (ROOT / "authors/index.html").read_text(encoding="utf-8-sig")
        self.assertIn('/authors/amiin-abdi.html', directory)
        self.assertIn('/authors/editorial-team.html', directory)

    def test_publisher_profile_lists_all_31_published_guides(self):
        doc = (ROOT / "authors/editorial-team.html").read_text(encoding="utf-8-sig")
        self.assertIn(f"Published guides ({len(self.manifest)})", doc)
        self.assertIn("/volume-units-info.html", doc)
        self.assertIn("publishing organization, not the individual author", doc)

    def test_staging_sitemap_includes_person_and_publisher_profiles(self):
        doc = (ROOT / "sitemaps/sitemap-guides.xml").read_text(encoding="utf-8-sig")
        self.assertIn("https://theuniversalconverter.com/authors/amiin-abdi.html", doc)
        self.assertIn("https://theuniversalconverter.com/authors/editorial-team.html", doc)


if __name__ == "__main__":
    unittest.main(verbosity=2)
