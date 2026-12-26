#!/usr/bin/env python3
"""
Flow-rate-only SEO page generator.

SAFE BY DEFAULT: with no arguments this script only considers the approved reciprocal pair
(acre-feet-per-day <-> cubic-meters-per-second) and never rewrites a page that already exists.
  --all                  consider every /flow-rate-converter/ URL in the sitemap
  --overwrite-existing   opt in to rewriting pages that already exist
  --dry-run              report what would be written, write nothing
  --output-root PATH     write pages under PATH instead of the repository root (for testing)
  --report PATH          write a JSON report (nothing is written by default)

This script does NOT duplicate or hand-edit any HTML. It reuses the shared
generator (generate_seo_pages_from_sitemap.py) and the shared template
(templates/kg-to-lbs-template.html) for all rendering. It only:

  1. Reads the real sitemap.xml to find every /flow-rate/ URL.
  2. Loads the true flow-rate unit catalog (extracted directly from the
     live app.js converter via Node, see extract_flow_units.js /
     flow_units_catalog.json) so units, symbols, and factors used on the
     generated pages are identical to the live converter.
  3. Matches each sitemap slug to its real from/to unit ids.
  4. Registers flow-specific "related conversions" and "about" text
     generators (context-aware, using only real existing sitemap pairs
     for links) without touching the behavior of any other category.
  5. Calls the shared generate_pages()/render_page() pipeline, restricted
     to flow-rate URLs only, so no other category or site file is
     touched.

No other file in the repository is modified by this script.
"""
import argparse
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

import generate_seo_pages_from_sitemap as gm  # the shared, untouched generator


class _CachedTemplatePath:
    """Wraps the real template Path so its (unchanged) content is read from
    disk once instead of once per generated page. Pure performance shim —
    does not alter template content, only how many times it's read."""

    def __init__(self, real_path: Path):
        self._real_path = real_path
        self._cache = None

    def exists(self):
        return self._real_path.exists()

    def read_text(self, encoding="utf-8"):
        if self._cache is None:
            self._cache = self._real_path.read_text(encoding=encoding)
        return self._cache

    def __getattr__(self, name):
        return getattr(self._real_path, name)


gm.TEMPLATE_PATH = _CachedTemplatePath(gm.TEMPLATE_PATH)

FLOW_CATALOG_PATH = ROOT / "flow-rate-unit-catalog.json"

# Route slugs use pluralised unit words that do not map to catalog ids by simple "-" -> "_"
# replacement. These explicit aliases are resolved first; a conservative plural fallback follows.
FLOW_SLUG_ALIASES = {
    "acre-feet-per-day": "acre_foot_per_day",
    "cubic-meters-per-second": "cubic_meter_per_second",
}

# The two units of the approved reciprocal pair, with the names/symbols their pages display.
# The catalog (and the app's generated labels) read "Cubic Meter per Seconds" / "m3/s"; the
# override is applied only to pages of the approved pair, never to other conversions.
APPROVED_PAIR_IDS = {("acre_foot_per_day", "cubic_meter_per_second"), ("cubic_meter_per_second", "acre_foot_per_day")}
SINGULAR_NAMES = {"acre_foot_per_day": "Acre-foot per day", "cubic_meter_per_second": "Cubic meter per second"}
PLURAL_NAMES = {"acre_foot_per_day": "Acre-feet per Day", "cubic_meter_per_second": "Cubic Meters per Second"}
DISPLAY_SYMBOLS = {"acre_foot_per_day": "ac ft/d", "cubic_meter_per_second": "m\u00b3/s"}

# Approved SEO copy (exact text; do not reword). Keyed by page path.
APPROVED_PAGES = {'/flow-rate-converter/acre-feet-per-day-to-cubic-meters-per-second/': {'title': 'Convert '
                                                                                 'Acre-feet per '
                                                                                 'Day to Cubic '
                                                                                 'Meters per '
                                                                                 'Second',
                                                                        'description': 'Convert '
                                                                                       'Acre-feet '
                                                                                       'per Day to '
                                                                                       'Cubic '
                                                                                       'Meters per '
                                                                                       'Second. '
                                                                                       'Factor: '
                                                                                       '0.0142764101568. '
                                                                                       'Acre-feet '
                                                                                       'per Day '
                                                                                       'equals '
                                                                                       'Cubic '
                                                                                       'Meters per '
                                                                                       'Second; '
                                                                                       'use the '
                                                                                       'formula to '
                                                                                       'compare '
                                                                                       'Acre-feet '
                                                                                       'per Day '
                                                                                       'with Cubic '
                                                                                       'Meters per '
                                                                                       'Second. '
                                                                                       'See the '
                                                                                       'Acre-feet '
                                                                                       'per Day '
                                                                                       'and Cubic '
                                                                                       'Meters per '
                                                                                       'Second '
                                                                                       'relationship.',
                                                                        'keywords': 'Acre-feet per '
                                                                                    'Day, '
                                                                                    'Acre-feet per '
                                                                                    'Day '
                                                                                    'conversion, '
                                                                                    'Acre-feet per '
                                                                                    'Day to Cubic '
                                                                                    'Meters per '
                                                                                    'Second, Cubic '
                                                                                    'Meters per '
                                                                                    'Second, Cubic '
                                                                                    'Meters per '
                                                                                    'Second '
                                                                                    'conversion, '
                                                                                    'flow rate '
                                                                                    'converter',
                                                                        'h1Description': 'Convert '
                                                                                         'Acre-feet '
                                                                                         'per Day '
                                                                                         'to Cubic '
                                                                                         'Meters '
                                                                                         'per '
                                                                                         'Second '
                                                                                         'with '
                                                                                         'factor '
                                                                                         '0.0142764101568. '
                                                                                         'Compare '
                                                                                         'Acre-feet '
                                                                                         'per Day '
                                                                                         'measurements '
                                                                                         'with '
                                                                                         'Cubic '
                                                                                         'Meters '
                                                                                         'per '
                                                                                         'Second '
                                                                                         'results. '
                                                                                         'Use '
                                                                                         'Acre-feet '
                                                                                         'per Day '
                                                                                         'and '
                                                                                         'Cubic '
                                                                                         'Meters '
                                                                                         'per '
                                                                                         'Second '
                                                                                         'for flow '
                                                                                         'reporting; '
                                                                                         'select '
                                                                                         '<a '
                                                                                         'href="/flow-rate-converter/cubic-meters-per-second-to-acre-feet-per-day/">Vice '
                                                                                         'Versa</a> '
                                                                                         'to '
                                                                                         'reverse.',
                                                                        'breadcrumb': 'Acre-feet '
                                                                                      'per Day to '
                                                                                      'Cubic '
                                                                                      'Meters per '
                                                                                      'Second'},
 '/flow-rate-converter/cubic-meters-per-second-to-acre-feet-per-day/': {'title': 'Convert Cubic '
                                                                                 'Meters per '
                                                                                 'Second to '
                                                                                 'Acre-feet per '
                                                                                 'Day',
                                                                        'description': 'Convert '
                                                                                       'Cubic '
                                                                                       'Meters per '
                                                                                       'Second to '
                                                                                       'Acre-feet '
                                                                                       'per Day. '
                                                                                       'Factor: '
                                                                                       '156250000000/2230689087. '
                                                                                       'Cubic '
                                                                                       'Meters per '
                                                                                       'Second '
                                                                                       'equals '
                                                                                       'Acre-feet '
                                                                                       'per Day; '
                                                                                       'compare '
                                                                                       'Cubic '
                                                                                       'Meters per '
                                                                                       'Second and '
                                                                                       'Acre-feet '
                                                                                       'per Day. '
                                                                                       'Use Cubic '
                                                                                       'Meters per '
                                                                                       'Second '
                                                                                       'with '
                                                                                       'Acre-feet '
                                                                                       'per Day.',
                                                                        'keywords': 'Cubic Meters '
                                                                                    'per Second, '
                                                                                    'Cubic Meters '
                                                                                    'per Second '
                                                                                    'conversion, '
                                                                                    'Cubic Meters '
                                                                                    'per Second to '
                                                                                    'Acre-feet per '
                                                                                    'Day, '
                                                                                    'Acre-feet per '
                                                                                    'Day, '
                                                                                    'Acre-feet per '
                                                                                    'Day '
                                                                                    'conversion, '
                                                                                    'flow rate '
                                                                                    'converter',
                                                                        'h1Description': 'Convert '
                                                                                         'Cubic '
                                                                                         'Meters '
                                                                                         'per '
                                                                                         'Second '
                                                                                         'to '
                                                                                         'Acre-feet '
                                                                                         'per Day '
                                                                                         'using '
                                                                                         '156250000000/2230689087. '
                                                                                         'Compare '
                                                                                         'Cubic '
                                                                                         'Meters '
                                                                                         'per '
                                                                                         'Second '
                                                                                         'with '
                                                                                         'Acre-feet '
                                                                                         'per Day; '
                                                                                         'convert '
                                                                                         'Cubic '
                                                                                         'Meters '
                                                                                         'per '
                                                                                         'Second '
                                                                                         'into '
                                                                                         'Acre-feet '
                                                                                         'per Day, '
                                                                                         'or '
                                                                                         'select '
                                                                                         '<a '
                                                                                         'href="/flow-rate-converter/acre-feet-per-day-to-cubic-meters-per-second/">Vice '
                                                                                         'Versa</a> '
                                                                                         'to '
                                                                                         'reverse.',
                                                                        'breadcrumb': 'Cubic '
                                                                                      'Meters per '
                                                                                      'Second to '
                                                                                      'Acre-feet '
                                                                                      'per Day'}}

_PAIR_SLUGS = {}  # (from_id, to_id) -> real slug, filled in main() from the sitemap


def _scoped(from_info, to_info):
    """Return copies of the unit infos with approved display names/symbols, only for the approved pair."""
    if (from_info["id"], to_info["id"]) not in APPROVED_PAIR_IDS:
        return from_info, to_info
    scoped = []
    for info in (from_info, to_info):
        copy = dict(info)
        copy["name"] = SINGULAR_NAMES.get(info["id"], info["name"])
        copy["symbol"] = DISPLAY_SYMBOLS.get(info["id"], info["symbol"])
        scoped.append(copy)
    return scoped[0], scoped[1]


def _plural_label(info):
    return PLURAL_NAMES.get(info["id"], info["name"])


def load_flow_catalog():
    with FLOW_CATALOG_PATH.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def get_sitemap_flow_urls():
    urls = gm.get_sitemap_paths(gm.SITEMAP_PATH)
    flow_urls = []
    for u in urls:
        # Fast path check without a full urlparse() per URL (394k+ URLs total).
        idx = u.find("://")
        rest = u[idx + 3:] if idx != -1 else u
        slash = rest.find("/")
        path = rest[slash:] if slash != -1 else "/"
        if path == "/flow-rate-converter/" or path.startswith("/flow-rate-converter/"):
            flow_urls.append(u)
    return flow_urls


_IRREGULAR_PLURALS = {"feet": "foot", "inches": "inch"}


def resolve_slug_token(token, slug_to_id):
    """Resolve one side of an 'a-to-b' slug to a catalog unit id.

    Order: exact slug, explicit alias, then a conservative plural fallback that singularises only
    the words before '-per-' (acre-feet-per-day -> acre-foot-per-day). Returns None if unresolved.
    """
    if token in slug_to_id:
        return slug_to_id[token]
    alias = FLOW_SLUG_ALIASES.get(token)
    if alias and alias in slug_to_id.values():
        return alias
    head, sep, tail = token.partition("-per-")
    words = [_IRREGULAR_PLURALS.get(w, w[:-1] if w.endswith("s") and not w.endswith("ss") else w) for w in head.split("-")]
    candidate = "-".join(words) + sep + tail
    return slug_to_id.get(candidate)


def match_pairs(slugs, slug_to_id):
    """Match each 'a-to-b' slug to a real (from_id, to_id) pair."""
    matched = {}
    skipped = []
    for s in slugs:
        positions = [m.start() for m in re.finditer("-to-", s)]
        candidates = []
        for pos in positions:
            left, right = s[:pos], s[pos + 4:]
            left_id = resolve_slug_token(left, slug_to_id)
            right_id = resolve_slug_token(right, slug_to_id)
            if left_id and right_id and left_id != right_id:
                candidates.append((left_id, right_id))
        if len(candidates) == 1:
            matched[s] = candidates[0]
        elif len(candidates) > 1:
            skipped.append({"slug": s, "reason": "ambiguous slug (multiple valid unit-pair splits)"})
        else:
            skipped.append({"slug": s, "reason": "no matching unit pair found in live converter catalog"})
    return matched, skipped


def split_top_bottom(name: str):
    """Split a compound flow-unit display name like 'Liter per Second' into (top, bottom)."""
    parts = re.split(r"\s+per\s+", name, maxsplit=1, flags=re.IGNORECASE)
    if len(parts) == 2:
        return parts[0].strip(), parts[1].strip()
    return name, ""


def singularize(word: str) -> str:
    if word.endswith("ies") and len(word) > 3:
        return word[:-3] + "y"
    if word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def build_flow_related_links(forward_index, backward_index, from_info, to_info, current_slug):
    """Related links built only from pages that really exist (real slugs from the sitemap)."""
    from_id, to_id = from_info["id"], to_info["id"]
    links = []
    seen_slugs = {current_slug}

    def add(src_id, dst_id, suffix=""):
        slug = _PAIR_SLUGS.get((src_id, dst_id))
        if not slug or slug in seen_slugs:
            return False
        src, dst = gm.get_unit_info(src_id), gm.get_unit_info(dst_id)
        links.append((f"{_plural_label(src)} to {_plural_label(dst)}{suffix}", f"/flow-rate-converter/{slug}/"))
        seen_slugs.add(slug)
        return True

    # Reverse conversion first (explicit reverse-conversion link).
    add(to_id, from_id, " (reverse)")

    # A few alternate targets from the same source unit.
    for other_to in sorted(forward_index.get(from_id, ())):
        if other_to != to_id:
            add(from_id, other_to)
        if len(links) >= 4:
            break

    # A couple of alternate sources into the same target unit.
    if len(links) < 6:
        for other_from in sorted(backward_index.get(to_id, ())):
            if other_from != from_id:
                add(other_from, to_id)
            if len(links) >= 6:
                break

    return links


def build_flow_about_text(from_info, to_info):
    from_info, to_info = _scoped(from_info, to_info)
    from_top, from_bottom = split_top_bottom(from_info["name"])
    to_top, to_bottom = split_top_bottom(to_info["name"])
    factor = float(from_info["factor"]) / float(to_info["factor"])
    from_bottom_s = singularize(from_bottom).lower() or "time interval"
    to_bottom_s = singularize(to_bottom).lower() or "time interval"
    return (
        f"This flow rate page converts {from_info['name']} ({from_info['symbol']}) to "
        f"{to_info['name']} ({to_info['symbol']}) using the exact volumetric flow rate factor "
        f"from the Universal Converter engine. A flow of one {from_top.lower()} every {from_bottom_s} "
        f"is the same physical flow as {gm.format_factor(factor)} {to_top.lower()}(s) every {to_bottom_s}, "
        f"so this page is useful for pipeline sizing, pump and pipe selection, HVAC airflow and liquid "
        f"handling, irrigation and water-supply planning, and lab or industrial process calculations that mix "
        f"metric, US customary, or imperial flow units."
    )


def build_flow_faqs(from_info, to_info, formula):
    from_info, to_info = _scoped(from_info, to_info)
    factor = float(from_info["factor"]) / float(to_info["factor"])
    reverse_factor = float(to_info["factor"]) / float(from_info["factor"])
    from_top, from_bottom = split_top_bottom(from_info["name"])
    to_top, to_bottom = split_top_bottom(to_info["name"])
    return [
        (
            f"How do you convert {from_info['name']} to {to_info['name']}?",
            f"Multiply the {from_info['name']} value by {gm.format_factor(factor)} to get {to_info['name']}. "
            f"The formula is {formula}.",
        ),
        (
            f"How many {to_info['name']} are in one {from_info['name']}?",
            f"One {from_info['name']} equals {gm.format_factor(factor)} {to_info['name']}.",
        ),
        (
            f"Can I convert {to_info['name']} back to {from_info['name']}?",
            f"Yes. Divide the {to_info['name']} value by {gm.format_factor(factor)}, or multiply by "
            f"{gm.format_factor(reverse_factor)}, to get {from_info['name']}.",
        ),
        (
            f"When would I use a {singularize(from_bottom).lower() or from_info['name'].lower()}-based flow unit like {from_info['name']}?",
            f"{from_info['name']} expresses volume moved per {singularize(from_bottom).lower() or 'time interval'}, which is "
            f"common in engineering, industrial, and utility contexts where flow is measured or billed over that "
            f"time period.",
        ),
    ]


def main(argv=None):
    parser = argparse.ArgumentParser(description="Flow Rate SEO page generator (safe by default)")
    parser.add_argument("--all", action="store_true", help="consider every /flow-rate-converter/ URL in the sitemap (default: only the approved reciprocal pair)")
    parser.add_argument("--overwrite-existing", action="store_true", help="opt in to rewriting pages that already exist")
    parser.add_argument("--skip-existing", action="store_true", help="deprecated no-op: skipping existing pages is the default")
    parser.add_argument("--dry-run", action="store_true", help="report what would be written; write nothing")
    parser.add_argument("--output-root", default=None, help="write pages under this folder instead of the repository root")
    parser.add_argument("--report", default=None, help="write a JSON report to this path (none is written by default)")
    args = parser.parse_args(argv)

    flow_catalog = load_flow_catalog()
    gm.UNIT_CATALOG.update(flow_catalog)
    gm.CATEGORY_LABELS.setdefault("flow-rate", "Flow Rate")
    gm.PAGE_OVERRIDES.update(APPROVED_PAGES)
    gm.EMIT_FAQ_SCHEMA = True

    slug_to_id = {uid.replace("_", "-"): uid for uid in flow_catalog}

    sitemap_flow_urls = get_sitemap_flow_urls()
    total_sitemap_flow_urls = len(sitemap_flow_urls)

    conversion_slugs = []
    has_category_root = False
    for u in sitemap_flow_urls:
        path = urlparse(u).path.strip("/")
        if path == "flow-rate-converter":
            has_category_root = True
            continue
        slug = path.split("/", 1)[1] if "/" in path else ""
        conversion_slugs.append(slug)

    matched, skipped = match_pairs(conversion_slugs, slug_to_id)

    forward_index = defaultdict(set)
    backward_index = defaultdict(set)
    for slug, (from_id, to_id) in matched.items():
        forward_index[from_id].add(to_id)
        backward_index[to_id].add(from_id)
        _PAIR_SLUGS[(from_id, to_id)] = slug

    # ---- Build the registry entries the shared generator will render. ----
    flow_registry = {}
    for slug, (from_id, to_id) in matched.items():
        from_info, to_info = _scoped(gm.get_unit_info(from_id), gm.get_unit_info(to_id))
        registry_key = f"flow-rate-converter/{slug}"
        flow_registry[registry_key] = {
            "slug": slug,
            "path": f"/flow-rate-converter/{slug}/",
            "category": "flow-rate",
            "fromUnitId": from_id,
            "toUnitId": to_id,
            "title": f"{from_info['name']} to {to_info['name']} Flow Rate Converter",
            "description": (
                f"Convert {from_info['name']} ({from_info['symbol']}) to {to_info['name']} "
                f"({to_info['symbol']}) instantly with exact volumetric flow rate factors."
            ),
            "value": "1",
        }

    # ---- Monkeypatch: inject our registry entries (isolated, in-memory). ----
    original_load_registry = gm.load_registry

    def patched_load_registry():
        reg = original_load_registry()
        reg.update(flow_registry)
        return reg

    gm.load_registry = patched_load_registry

    # ---- Monkeypatch: flow-aware related links / about text / FAQs. ----
    original_build_related_links = gm.build_related_links
    original_build_about_text = gm.build_about_text
    original_build_faqs = gm.build_faqs

    def patched_build_related_links(from_info, to_info, current_slug):
        if from_info.get("category") == "flow" and to_info.get("category") == "flow":
            return build_flow_related_links(forward_index, backward_index, from_info, to_info, current_slug)
        return original_build_related_links(from_info, to_info, current_slug)

    def patched_build_about_text(from_info, to_info, category):
        if category == "flow-rate":
            return build_flow_about_text(from_info, to_info)
        return original_build_about_text(from_info, to_info, category)

    def patched_build_faqs(from_info, to_info, formula):
        if from_info.get("category") == "flow" and to_info.get("category") == "flow":
            return build_flow_faqs(from_info, to_info, formula)
        return original_build_faqs(from_info, to_info, formula)

    # Approved-pair display names/symbols (singular name, m³/s) are applied only while rendering a page
    # of the approved pair, so no other conversion's labels change.
    original_get_unit_info = gm.get_unit_info
    original_render_page = gm.render_page
    current = {"pair": None}

    def patched_get_unit_info(unit_id):
        info = original_get_unit_info(unit_id)
        if current["pair"] in APPROVED_PAIR_IDS and unit_id in SINGULAR_NAMES:
            info = dict(info)
            info["name"] = SINGULAR_NAMES[unit_id]
            info["symbol"] = DISPLAY_SYMBOLS[unit_id]
        return info

    def patched_render_page(page_data, canonical, depth):
        current["pair"] = (page_data.get("fromUnitId"), page_data.get("toUnitId"))
        try:
            return original_render_page(page_data, canonical, depth)
        finally:
            current["pair"] = None

    gm.get_unit_info = patched_get_unit_info
    gm.render_page = patched_render_page
    gm.build_related_links = patched_build_related_links
    gm.build_about_text = patched_build_about_text
    gm.build_faqs = patched_build_faqs

    # ---- Select what to generate. Default: the approved pair only. ----
    if args.all:
        target_urls = list(sitemap_flow_urls)
    else:
        by_path = {urlparse(u).path: u for u in sitemap_flow_urls}
        missing = [p for p in APPROVED_PAGES if p not in by_path]
        if missing:
            raise SystemExit(f"Approved page(s) missing from the sitemap, refusing to continue: {missing}")
        target_urls = [by_path[p] for p in APPROVED_PAGES]

    out_root = Path(args.output_root).resolve() if args.output_root else gm.ROOT
    generated = gm.generate_pages(target_urls, out_root, overwrite=args.overwrite_existing, dry_run=args.dry_run)

    report = {
        "total_flow_rate_urls_in_sitemap": total_sitemap_flow_urls,
        "considered_urls": len(target_urls),
        "pages_written" if not args.dry_run else "pages_that_would_be_written": generated,
        "overwrite_existing": bool(args.overwrite_existing),
        "category_root_in_sitemap": has_category_root,
        "matched_conversion_pairs": len(matched),
        "skipped_pages": skipped,
        "skipped_count": len(skipped),
        "errors": [],
    }
    if args.report:
        with open(args.report, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(report, fh, indent=2)

    print(json.dumps(report, indent=2)[:2000])


if __name__ == "__main__":
    main()
