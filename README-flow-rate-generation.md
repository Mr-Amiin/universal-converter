# Flow Rate Page Generation — Tooling Notes

## Current status

The Flow Rate section of the site consists of the category landing page
(`flow-rate/index.html`) and the individual conversion pages that currently exist
under `flow-rate/`. The large set of generated Flow Rate conversion pages described
in earlier versions of this document is **no longer part of the repository or the
published site**: it was removed in an earlier commit that pruned the Density and Flow
Rate pages and links. `sitemap.xml`, its `sitemap-NNNN.xml` files and
`sitemap-data/flow-rate.json` list only the pages that remain.

Nothing below should be read as a statement that the removed pages are published.

## Files kept for reference

- **`generate_flow_rate_pages.py`** (a copy lives in `TOOLING/`) — the generator that
  produced the earlier, larger set. It reuses the shared
  `generate_seo_pages_from_sitemap.py` and the shared page template, reads the
  `/flow-rate/` URLs listed in the sitemap, and matches each slug to a unit pair in the
  catalog below. It was written for the earlier set and has **not** been re-validated
  against the current, pruned sitemap, so review its output before relying on it.
- **`flow-rate-unit-catalog.json`** (also in `TOOLING/`) — flow-rate unit definitions
  extracted by running the converter logic in `app.js` headlessly. It reflects the
  converter as it was when the file was generated; regenerate it if units change.
- **`extract_flow_units_from_appjs.js`** (also in `TOOLING/`) — the Node harness that
  extracts the catalog. It needs a local copy of `app.js` that exposes the category list:
  1. Copy `app.js` to `app_extract.js`.
  2. After the line that builds `categories`, add
     `if (typeof global !== "undefined") { global.__ALL_CATEGORIES__ = categories; }`.
  3. Adjust the `require()` path in the harness to point at `app_extract.js`, then run
     `node extract_flow_units_from_appjs.js` to rewrite the catalog JSON.
- **`flow-rate-generation-report.json`** — the machine-readable report from the earlier
  full run. It is a historical record of that run, not a description of what is
  published today.

## Regenerating pages

1. Keep `generate_flow_rate_pages.py` and `flow-rate-unit-catalog.json` in the site's
   root folder, next to `sitemap.xml`, `app.js` and `templates/`.
2. Run `python3 generate_flow_rate_pages.py`.
3. It writes only under `flow-rate/`, and only for the Flow Rate URLs the sitemap lists.

After adding or removing pages, update the sitemaps with `update_sitemaps.py` and check
them with `validate_sitemaps.py` (see `DEPLOYMENT_CHECKLIST.md`).
