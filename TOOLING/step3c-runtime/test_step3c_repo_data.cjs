"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  UC_STEP3C_CLDR_RULES,
  ucStep3cComposeCandidateUnitName
} = require("./step3c-cldr-composition.js");

const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, "..", "..");
const locales = ["ar", "de", "es", "fr", "hi", "id", "it", "ja", "ko", "pt", "so", "tr", "zh"];
const candidates = [
  "quettameter",
  "square_millimeter",
  "cubic_centimeter",
  "kilogram_per_cubic_meter",
  "newton_meter_per_radian"
];
const prefixType = {
  quettameter: "quetta",
  square_millimeter: "milli",
  cubic_centimeter: "centi"
};
const expectedPrefixBlocks = {
  quetta: new Set(["es", "hi", "id", "ko", "tr", "zh"]),
  milli: new Set(["ar", "pt"]),
  centi: new Set(["pt"])
};
const resultCounts = { composed: 0, prefixBlocked: 0, somaliHeld: 0, exactAlreadyPresent: 0 };

for (const locale of locales) {
  const file = path.join(repoRoot, "i18n-seo", `${locale}.json`);
  assert.ok(fs.existsSync(file), `Missing locale dictionary: ${file}`);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(data.lang, locale, `${locale}: dictionary language mismatch`);
  assert.ok(data.units && typeof data.units === "object", `${locale}: units map missing`);
  assert.ok(data.prefixes && typeof data.prefixes === "object", `${locale}: prefixes map missing`);

  for (const id of candidates) {
    // Production getUnitDisplayName returns this exact full-unit translation
    // before composeGeneratedUnitName is called. Preserve that precedence.
    if (typeof data.units[id] === "string" && data.units[id]) {
      resultCounts.exactAlreadyPresent++;
      continue;
    }

    const composed = ucStep3cComposeCandidateUnitName({ id }, data, locale);
    if (locale === "so") {
      assert.equal(composed, null, `Somali must stay held: ${id}`);
      resultCounts.somaliHeld++;
      continue;
    }

    if (prefixType[id]) {
      const prefix = prefixType[id];
      const cldrPattern = UC_STEP3C_CLDR_RULES[locale].prefixes[prefix];
      const cldrStem = cldrPattern.replace("{0}", "");
      const dictionaryStem = data.prefixes[prefix];
      const mismatch = cldrStem !== dictionaryStem;
      const expectedMismatch = expectedPrefixBlocks[prefix].has(locale);
      assert.equal(mismatch, expectedMismatch, `${locale}/${prefix}: prefix eligibility differs from the reviewed matrix`);
      if (mismatch) {
        assert.equal(composed, null, `${locale}/${id}: conflicting prefix must be blocked`);
        resultCounts.prefixBlocked++;
      } else {
        assert.equal(typeof composed, "string", `${locale}/${id}: expected CLDR composition`);
        assert.ok(composed.length > 0);
        resultCounts.composed++;
      }
    } else {
      assert.equal(typeof composed, "string", `${locale}/${id}: expected CLDR composition`);
      assert.ok(composed.length > 0);
      resultCounts.composed++;
    }
  }
}

assert.equal(resultCounts.prefixBlocked, 9, "Expected exactly nine prefix reconciliation exclusions");
assert.equal(resultCounts.somaliHeld, 5, "Expected five Somali grammar-profile holds");
assert.equal(resultCounts.exactAlreadyPresent, 0, "Candidate full-unit translations changed; reconcile the test scope before installing");
assert.equal(resultCounts.composed, 51, "Expected 51 compositions using the repository's actual locale dictionaries");

console.log(`PASS: ${resultCounts.composed}/51 candidate compositions using actual i18n-seo JSON`);
console.log(`PASS: ${resultCounts.prefixBlocked}/9 prefix disagreements blocked using actual dictionary values`);
console.log(`PASS: ${resultCounts.somaliHeld}/5 Somali candidates held`);
console.log(`PASS: ${resultCounts.exactAlreadyPresent} full candidate translations; exact-lookup precedence preserved`);
