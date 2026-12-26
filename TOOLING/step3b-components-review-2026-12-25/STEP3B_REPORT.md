# Step 3B: remaining unit-name components (DRAFT for review)

Prepared 2026-12-25. Nothing was changed in your repository or site. Nothing here is approved or wired in.

## What happened to the 208 components
| Outcome | Components |
|---|---|
| New drafts, 13 languages each | 124 (+1 singular, "knot") |
| Reused from existing dictionary or Tier A | 26 (category labels) |
| Symbols kept as symbols (km/h, psi, GB...) | 24 |
| Already covered by a full Phase 2 name (locked) | 21 |
| Plural or spelling variants of another component | 9 |
| Number plus unit, composed later | 4 |

Draft confidence (per component): high 53, medium 55, low 17. Low means rare or historical units (cubit, rood, township, chain, link...) and informal cooking terms. **All Somali drafts need native review.**

## Consistency with your approved Phase 2 wording
I compared every draft term with the approved wording of the Phase 2 units that contain the same word (319 language-level comparisons). Approved wording always wins, so I replaced 44 draft terms with the approved ones (for example Italian "staio" and Turkish "kile" for bushel, Somali "fuudh" for foot, Turkish "vat" and "jul"). After that, 308 of 319 comparisons agree. The 11 that differ are listed in `PHASE2_TERM_CONSISTENCY_CHECK.csv`; they are mostly different units (boiler horsepower, pound-foot squared) or fused forms, but please check them.

## English source fixes (proposed only, NOT applied)
`ENGLISH_SOURCE_FIX_PROPOSALS.csv` lists 674 flagged names (673 with a proposed correction, 1 needing none): plural time words ("per Hours" becomes "per Hour") and names that repeat their symbol ("km/h (km/h)" becomes "Kilometer per hour (km/h)"). Changing them means editing the registry or generators, which needs your explicit approval and a decision on how to handle existing URLs and the search index.

## Files
- `COMPONENT_GLOSSARY_v2.csv`: all components with status, confidence and every available translation.
- `BATCH3B_REVIEW_LONG.csv`: one row per language and component for APPROVE / REVISE / HOLD, reviewer name and date.
- `OVERRIDES_ALIGNED_TO_PHASE2.csv`, `PHASE2_TERM_CONSISTENCY_CHECK.csv`, `ENGLISH_SOURCE_FIX_PROPOSALS.csv`.

## Still open
1. Native reviewers per language (Somali, Arabic and Hindi first).
2. Spanish and French Phase 2 wording is still partly unresolved, so terms in those two languages cannot yet be cross-checked against approved wording.
3. Go-ahead for 3C: per-language composition rules, then generating all names as a candidate dictionary for review.
4. Whether to apply the English source fixes.
