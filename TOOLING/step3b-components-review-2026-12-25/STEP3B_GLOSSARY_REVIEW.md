# Step 3B glossary review — structural audit

**Review date:** 2026-12-26  
**Source package:** UC Step3B, prepared 2026-12-25  
**Scope:** data integrity, status coverage, component/review-sheet completeness, and semantic classification of the 11 Phase 2 comparison exceptions.  
**Not in scope:** native-speaker approval of the 13 language columns. Nothing in this audit marks any draft translation as linguistically approved.

## Overall result

- 610 unique component rows; no duplicate `component_en` identifiers were found.
- All rows have values for the 13 supplied language columns unless blankness is required by their status.
- The machine-draft review worksheet has 1,625 rows: 125 components × 13 languages. All 1,625 review decisions are blank.
- The CLDR review queue contains 180 components × 13 languages = 2340 rows. The original package did not include this worksheet; this audit adds it as a separate review queue. All decisions remain blank.
- 44 Phase 2 overrides are recorded in the source package. They are preserved as source decisions; this audit does not certify the linguistic suitability of every override.
- All 11 Phase 2 substring comparisons are structurally adjudicated as `KEEP DRAFT` for the standalone component, with the rationale recorded in `PHASE2_TERM_CONSISTENCY_ADJUDICATED.csv`. This does not approve those translations.
- 674 English source-name proposals remain a separate, unapplied workstream.

## Status inventory

| Status | Rows |
|---|---:|
| `DRAFT_CLDR_NEEDS_REVIEW` | 180 |
| `KEEP_CODE` | 156 |
| `DRAFT_MACHINE_NEEDS_NATIVE_REVIEW` | 125 |
| `LOCKED_FOR_RESOLVED_LANGS_OTHERS_PENDING_PHASE2` | 65 |
| `REUSED` | 26 |
| `KEEP_SYMBOL` | 24 |
| `COVERED_BY_PHASE2_FULL_NAME` | 21 |
| `COMPOSED_NUMBER_PLUS_UNIT` | 4 |
| `PLURAL_VARIANT_OF:kilometer` | 1 |
| `PLURAL_VARIANT_OF:knot` | 1 |
| `PLURAL_VARIANT_OF:liter` | 1 |
| `PLURAL_VARIANT_OF:meter` | 1 |
| `PLURAL_VARIANT_OF:mile` | 1 |
| `PLURAL_VARIANT_OF:radian` | 1 |
| `PLURAL_VARIANT_OF:revolution` | 1 |
| `PLURAL_VARIANT_OF:us gallon` | 1 |
| `VARIANT_OF:newton meter` | 1 |
| **Total** | **610** |

## Findings that must remain visible

### 1. The report's count is off by one

Its outcome arithmetic is 125 new drafts (124 + the singular `knot`) + 26 reused + 24 symbols + 21 Phase 2 full-name coverage + 9 variants + 4 number/unit compositions = **209**, not the headline **208**.

### 2. The machine-draft review sheet is complete for its stated scope, but not for the whole glossary

The 1,625-row sheet covers only the 125 `DRAFT_MACHINE_NEEDS_NATIVE_REVIEW` components. The 180 `DRAFT_CLDR_NEEDS_REVIEW` components had no long-form review sheet. `CLDR_REVIEW_LONG.csv` now provides 2,340 blank decision rows (180 × 13 languages); it does not pre-approve any entries.

### 3. The 11 Phase 2 comparison differences are not safe to resolve with substring replacement

- Italian `ampere` vs `Amperora`: an ampere-hour compound is fused and cannot be treated as the standalone ampere component.
- Six `pound-foot` rows compare a standalone pound-foot component with the distinct full unit `pound-foot squared`. The square modifier changes the compound.
- Four `horsepower` rows compare unqualified/mechanical horsepower candidates with `boiler horsepower`, a distinct thermal boiler-capacity unit. Boiler horsepower is not the same quantity as ordinary mechanical horsepower; ASHRAE defines boiler horsepower using boiler evaporation/heat-output capacity, while DOE's fundamentals text gives mechanical horsepower as 550 ft·lbf/s. See references below.

All 11 are marked `KEEP DRAFT` only to say “do not replace this component with that other full-unit phrase.” Their translation fields remain unapproved. Portuguese and Italian horsepower candidates also need technical review to distinguish mechanical and metric horsepower terminology.

### 4. One usage-count cell is not numeric

The `knot` row has `uses_in_names` = `1 (singular of knots)` rather than an integer. It is retained verbatim in source material. Any scripts that sort or sum this field must parse a leading numeric value and retain the explanatory note.

### 5. Status blanks are intentional in several categories

- `COMPOSED_NUMBER_PLUS_UNIT`: four rows have no standalone language value because they are to be composed later.
- `COVERED_BY_PHASE2_FULL_NAME`: 21 rows defer to a full Phase 2 unit name.
- `LOCKED_FOR_RESOLVED_LANGS_OTHERS_PENDING_PHASE2`: Spanish and French remain blank in the 65 rows, consistent with the package's note that those Phase 2 entries are unresolved.
- Variant rows defer to their canonical component instead of duplicating translations.

## CLDR review prioritization

Priority here is based solely on `uses_in_names`, not on translation correctness:

| Component | Uses in names | Priority |
|---|---:|---|
| meter | 1989 | P1 |
| liter | 1895 | P1 |
| gram | 1774 | P1 |
| second | 1769 | P1 |
| foot | 96 | P1 |
| minute | 86 | P1 |
| hour | 83 | P1 |
| fluid ounce | 81 | P1 |
| gallon | 81 | P1 |
| yard | 81 | P1 |
| day | 80 | P1 |
| inch | 79 | P1 |
| pound | 78 | P1 |
| ounce | 76 | P1 |
| month | 70 | P1 |
| stone | 70 | P1 |
| week | 70 | P1 |
| year | 70 | P1 |
| mile | 21 | P2 |
| acre | 18 | P2 |


The highest-frequency CLDR components should be reviewed first because an error could affect many generated names. This is a prioritization recommendation only.

## Review acceptance rules

1. `APPROVE` requires a reviewer competent in the target language and the specific unit terminology.
2. `REVISE` requires a non-empty `revised_text`, with reviewer and date.
3. `HOLD` means the language form, domain sense, or grammar is unresolved; it must not feed candidate composition.
4. Machine and CLDR candidate forms remain distinct from locked Phase 2 terms, reused translations, symbols, codes and alias variants.
5. Do not treat a substring match against a complete translated unit name as proof that a component translation is correct.

## External technical references

- Unicode CLDR, [Unit Names and Patterns](https://cldr.unicode.org/translation/units/unit-names-and-patterns): explains standalone display names, plural forms and compound patterns (`per`, `times`, powers and prefixes).
- Unicode UTS #35, [Compound Units](https://www.unicode.org/reports/tr35/tr35-general.html): describes structured compound unit patterns and language-specific grammatical derivation.
- ASHRAE Terminology, [boiler horsepower](https://terminology.ashrae.org/?searchType=contains&term=btu): defines boiler horsepower using equivalent evaporation and heat output.
- U.S. Department of Energy, [Fundamentals Handbook — Thermodynamics](https://www.energy.gov/sites/default/files/2026-04/DOE-HDBK-1012-92_VOL1.pdf#page=50): describes mechanical horsepower in relation to 550 ft·lbf/s.
