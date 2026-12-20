# Universal Converter Articles

This directory is the central, version-controlled home for article authoring sources, drafts and briefs.

## Directory structure

- `drafts/` — complete working drafts that have not yet been converted to the site's `.guide` source format.
- `briefs/` — approved topic briefs, outlines, research notes and technical issues to resolve.
- `content/` — authoritative `.guide` source files used by the Measurement Knowledge Centre builder.

## Source of truth and generated pages

The `.guide` files in `content/` are the authoritative sources for published Knowledge Centre articles. The publishing tools remain under `TOOLING/guides_library/`; the builder reads sources from `articles/content/`.

Generated HTML pages intentionally remain at their current repository-root paths (for example, `bearings-and-azimuths-info.html`) because those paths are the public URLs served by the site. They are generated outputs, not duplicate editorial source files. The builder also updates the guide manifest, Knowledge Centre, author pages and staging sitemap as designed.

## Adding an article

1. Start with a brief in `briefs/` or a complete draft in `drafts/`.
2. Check the proposed topic against existing articles and converter pages to avoid overlap.
3. Research definitions and conversion factors using authoritative sources; record what each source supports.
4. Complete and verify the article's worked examples independently.
5. Convert the approved draft into the numbered `.guide` format in `content/`. Continue numbering after the current highest source number. Keep the source filename, article slug and generated HTML filename distinct where the builder's schema requires it.
6. Add any new source IDs to `TOOLING/guides_library/sources.json` and reference those IDs in the article front matter.
7. Run the guide builder in `--check` mode first. After a separately reviewed article release, run the builder to generate the HTML and related publishing outputs.
8. Run the search-index checks and the relevant tests. Update the service-worker guide navigation list when a new published page is released.
9. Review the generated article, author attribution, publisher attribution, internal links, canonical URL, structured data and sitemap output.
10. Keep publication, commit, push and deployment approvals separate.

## Naming

Use a two-digit or wider sequential number followed by a descriptive kebab-case slug, for example `32-bearings-and-azimuths.guide`. Do not reuse a number. The builder derives the article number from this prefix.

## Editorial quality

Each article must add distinct value beyond a converter hub or an existing article. Explain the measurement, definitions, use cases and limitations; include correct formulas and transparent worked examples; distinguish exact conversions from approximations; and cite credible sources. Never invent independent review, professional qualifications or publication dates.

The site-wide guide build and tests must derive the current guide count from the actual source files and generated manifest, not a permanent hard-coded count.
