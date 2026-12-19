"""
Tests for the current visible conversion list on category hubs.

The current hubs use allConversionsList. They do not use the older
pre-3d3c585502d disclosure panel, toggle, or search controls.

Run:
    py -3 -m unittest tests.test_seo_links_disclosure -v
"""

import re
import sys
import unittest

from tests.test_category_landing_converter import (
    BrowserCase,
    CONVERTER_CATEGORIES,
    GUIDE_LINK_RENAMES,
    ROOT,
    git_head,
)

sys.path.insert(0, str(ROOT))
import generate_search_index as gsi

PAGES = list(CONVERTER_CATEGORIES)
ANCHOR = re.compile(r"<a\b[^>]*>.*?</a>", re.S)


def hub_folder(category):
    return gsi.category_folder_slug(category)


def hub_path(category):
    return ROOT / hub_folder(category) / "index.html"


def without_converter(html):
    start = html.find('<section class="converter-section')
    if start < 0:
        return html
    depth = 0
    for match in re.finditer(r"<section\b|</section>", html[start:]):
        depth += -1 if match.group(0) == "</section>" else 1
        if depth == 0:
            return html[:start] + html[start + match.end():]
    return html


def section(html):
    start = html.find(
        '<section class="all-conversions-hub" id="allConversions"'
    )
    if start < 0:
        raise AssertionError("all-conversions-hub section is missing")
    depth = 0
    for match in re.finditer(r"<section\b|</section>", html[start:]):
        depth += -1 if match.group(0) == "</section>" else 1
        if depth == 0:
            return html[start:start + match.end()]
    raise AssertionError("Could not find the end of all-conversions-hub")


class TestStaticHtml(unittest.TestCase):
    def test_every_hub_has_the_current_visible_conversion_list(self):
        obsolete_markers = (
            'id="allConversionsPanel"',
            'id="allConversionsGrid"',
            'id="allConversionsToggle"',
            'id="allConversionsSearch"',
            'id="allConversionsCount"',
            'class="seo-links-panel"',
            'class="seo-links-actions"',
            'class="seo-links-toggle"',
            "<noscript>",
        )
        for category in PAGES:
            with self.subTest(category=category):
                sec = section(hub_path(category).read_text(encoding="utf-8"))
                self.assertEqual(sec.count('id="allConversionsTitle"'), 1)
                self.assertEqual(sec.count('id="allConversionsList"'), 1)
                list_tag = re.search(
                    r'<(?:ul|div)\b[^>]*\bid="allConversionsList"[^>]*>', sec
                )
                self.assertIsNotNone(list_tag)
                self.assertIn('role="list"', list_tag.group(0))
                self.assertNotRegex(list_tag.group(0), r"\shidden(?:\s|=|>)")
                self.assertGreater(sec.count('class="conversion-card"'), 0)
                for marker in obsolete_markers:
                    self.assertNotIn(marker, sec, marker)

    def test_all_original_links_and_metadata_unchanged_vs_head(self):
        total = 0
        for category in PAGES:
            with self.subTest(category=category):
                now = (
                    hub_path(category).read_bytes().decode("utf-8").replace("\r\n", "\n")
                )
                folder = hub_folder(category)
                head_html = git_head(f"{folder}/index.html")
                if category in GUIDE_LINK_RENAMES:
                    # The approved guide-link migrations are already present in HEAD.
                    # Compare both versions as-is; do not rewrite the working-tree HTML.
                    old_page, new_page = GUIDE_LINK_RENAMES[category]
                    old_href = f'href="../{old_page}"'
                    new_href = f'href="../{new_page}"'

                    self.assertEqual(now.count(new_href), 1)
                    self.assertEqual(now.count(old_href), 0)
                    self.assertEqual(head_html.count(new_href), 1)
                    self.assertEqual(head_html.count(old_href), 0)

                self.assertEqual(ANCHOR.findall(now), ANCHOR.findall(head_html))
                total += len(ANCHOR.findall(now))
                self.assertEqual(
                    now[:now.index("</head>")],
                    head_html[:head_html.index("</head>")],
                )

                def json_ld(html):
                    return re.findall(
                        r'<script type="application/ld\+json"[^>]*>.*?</script>',
                        html,
                        re.S,
                    )

                def headings(html):
                    return re.findall(r"<h[1-3][^>]*>.*?</h[1-3]>", without_converter(html), re.S)

                self.assertEqual(json_ld(now), json_ld(head_html))
                self.assertEqual(headings(now), headings(head_html))
        print(f"\n[audit] anchors identical to HEAD across {len(PAGES)} hubs: {total}")

    def test_legacy_disclosure_css_block_remains_scoped(self):
        css = (ROOT / "src" / "styles.css").read_text(encoding="utf-8")
        self.assertEqual(css.count("BEGIN seo-links-disclosure"), 1)
        block = css[
            css.index("/* BEGIN seo-links-disclosure */"):
            css.index("/* END seo-links-disclosure */")
        ]
        selectors = re.findall(r"(?:^|\})\s*([^{}@/]+?)\s*\{", block)
        self.assertTrue(
            selectors and all(".seo-links-" in item for item in selectors), selectors
        )


class TestBrowser(BrowserCase):
    def page(self, category, width=1280, height=900):
        return self.open(f"/{hub_folder(category)}/", width, height)

    def test_conversion_lists_are_visible_by_default(self):
        for category in PAGES:
            with self.subTest(category=category):
                html = hub_path(category).read_text(encoding="utf-8")
                list_html = html.split('id="allConversionsList"', 1)[1].split(
                    "</ul>", 1
                )[0]
                expected = list_html.count('class="conversion-card"')
                page = self.page(category)
                try:
                    self.assertTrue(page.is_visible("#allConversionsTitle"))
                    self.assertTrue(page.is_visible("#allConversionsList"))
                    actual = page.locator(
                        "#allConversionsList .conversion-card"
                    ).count()
                    self.assertEqual(actual, expected)
                    self.assertGreater(actual, 0)
                    self.assertEqual(page.locator("#allConversionsPanel").count(), 0)
                    self.assertEqual(page.locator("#allConversionsToggle").count(), 0)
                    self.assertEqual(page.errors, [])
                finally:
                    page.close()

    def test_converter_and_page_unaffected(self):
        for category in PAGES:
            with self.subTest(category=category):
                page = self.page(category)
                try:
                    self.assertNotEqual(page.input_value("#toValue"), "")
                    self.assertEqual(page.locator("#categoryList button").count(), 1)
                    self.assertEqual(page.input_value("#fromValue"), "1")
                    self.assertEqual(page.locator("h1").count(), 1)
                    self.assertEqual(page.errors, [])
                finally:
                    page.close()

    def test_mobile_conversion_list_has_no_horizontal_overflow(self):
        for category in PAGES:
            with self.subTest(category=category):
                page = self.page(category, 375, 800)
                try:
                    self.assertTrue(page.is_visible("#allConversionsList"))
                    box = page.locator("#allConversionsList").bounding_box()
                    self.assertIsNotNone(box)
                    self.assertGreaterEqual(box["width"], 250)
                    self.assertTrue(
                        page.evaluate(
                            "document.documentElement.scrollWidth <= window.innerWidth + 1"
                        )
                    )
                    self.assertTrue(
                        page.locator(
                            "#allConversionsList .conversion-card"
                        ).first.is_visible()
                    )
                    self.assertEqual(page.errors, [])
                finally:
                    page.close()

    def test_without_javascript_conversion_links_remain_visible(self):
        context = self.browser.new_context(
            viewport={"width": 1280, "height": 900},
            java_script_enabled=False,
            service_workers="block",
        )
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(self.base + "/torque-converter/", wait_until="load")
        self.assertTrue(page.is_visible("#allConversionsTitle"))
        self.assertTrue(page.is_visible("#allConversionsList"))
        self.assertGreater(
            page.locator("#allConversionsList .conversion-card").count(), 0
        )
        self.assertEqual(page.locator("#allConversionsToggle").count(), 0)


if __name__ == "__main__":
    unittest.main()
