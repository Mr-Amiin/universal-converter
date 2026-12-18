# Guides content-generation rules

These rules apply to every Measurement Knowledge Centre guide, to `build_guides.py` and to any other tool that generates or updates guide pages.

## Never publish internal workflow status
- Published pages must not show internal editorial or review statuses, for example "Independent technical review: Pending", "review pending", "awaiting verification" or "not yet reviewed".
- Track review status for unreviewed guides in the private editorial workflow (an issue tracker or private notes). Do not store it in guide sources, authors.json, templates or generated pages.
- `build_guides.py` enforces this. It fails the build if a generated page matches the internal-status pattern (`INTERNAL_STATUS`) or if a `.guide` front matter carries a review or verification status key (only `reviewer` is allowed).
- `tests/test_guides_no_internal_status.py` checks the published HTML and the builder against the same rule.

## When a reviewer line may appear
- A line such as "Independent technical review: <name>, <date>" is generated only when a guide's front matter has a `reviewer` record naming a Person listed in `authors.json`, a real `YYYY-MM-DD` date and an `evidence` note (document, link or correspondence reference) that shows the review took place. The evidence note is kept in the source and is not printed.
- Do not invent reviewers, qualifications, dates or verification claims. Do not add a technical-accuracy statement unless evidence for the specific guide exists.
- Absence of a reviewer line is the normal state. Nothing replaces it on the page.

## What stays visible
- Author or publisher byline, publication date where evidenced, modification date in structured data, references with "Used for" notes, and honest limits stated in the text (for example that a worked example uses an assumed input, or that a regional figure could not be confirmed).
- Honest limits belong in the guide's own explanation of the method. They are not review statuses and must not be worded as "pending".
