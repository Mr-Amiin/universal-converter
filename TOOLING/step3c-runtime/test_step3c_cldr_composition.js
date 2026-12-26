"use strict";
const assert = require("node:assert/strict");
const { ucStep3cComposeCandidateUnitName } = require("./step3c-cldr-composition.js");

const languages = ["ar", "de", "es", "fr", "hi", "id", "it", "ja", "ko", "pt", "so", "tr", "zh"];
const candidates = [
  "quettameter",
  "square_millimeter",
  "cubic_centimeter",
  "kilogram_per_cubic_meter",
  "newton_meter_per_radian"
];

// Existing dictionary prefix stems. Nine CLDR/dictionary disagreements are blocked.
const prefixes = {
  ar: { quetta: "كويتا", centi: "سنتي", milli: "ميلي" },
  de: { quetta: "Quetta", centi: "Zenti", milli: "Milli" },
  es: { quetta: "cuetta", centi: "centi", milli: "mili" },
  fr: { quetta: "quetta", centi: "centi", milli: "milli" },
  hi: { quetta: "क्वेटा", centi: "सेंटी", milli: "मिली" },
  id: { quetta: "kuetta", centi: "senti", milli: "mili" },
  it: { quetta: "quetta", centi: "centi", milli: "milli" },
  ja: { quetta: "クエタ", centi: "センチ", milli: "ミリ" },
  ko: { quetta: "쿠에타", centi: "센티", milli: "밀리" },
  pt: { quetta: "quetta", centi: "centi", milli: "mili" },
  so: { quetta: "quetta", centi: "senti", milli: "milli" },
  tr: { quetta: "ketta", centi: "santi", milli: "mili" },
  zh: { quetta: "夸它", centi: "厘", milli: "毫" }
};

// Singular base labels. The exact millimeter/centimeter records are deliberately
// supplied so the tests prove that an exact component translation is retained.
const units = {
  ar: { meter: "متر", kilogram: "كيلوغرام", newton: "نيوتن", radian: "راديان", millimeter: "مليمتر", centimeter: "سنتيمتر" },
  de: { meter: "Meter", kilogram: "Kilogramm", newton: "Newton", radian: "Radiant", millimeter: "Millimeter", centimeter: "Zentimeter" },
  es: { meter: "Metro", kilogram: "Kilogramo", newton: "Newton", radian: "Radián", millimeter: "Milímetro", centimeter: "Centímetro" },
  fr: { meter: "Mètre", kilogram: "Kilogramme", newton: "Newton", radian: "Radian", millimeter: "Millimètre", centimeter: "Centimètre" },
  hi: { meter: "मीटर", kilogram: "किलोग्राम", newton: "न्यूटन", radian: "रेडियन", millimeter: "मिलीमीटर", centimeter: "सेंटीमीटर" },
  id: { meter: "Meter", kilogram: "Kilogram", newton: "Newton", radian: "Radian", millimeter: "Milimeter", centimeter: "Sentimeter" },
  it: { meter: "Metro", kilogram: "Chilogrammo", newton: "Newton", radian: "Radiante", millimeter: "Millimetro", centimeter: "Centimetro" },
  ja: { meter: "メートル", kilogram: "キログラム", newton: "ニュートン", radian: "ラジアン", millimeter: "ミリメートル", centimeter: "センチメートル" },
  ko: { meter: "미터", kilogram: "킬로그램", newton: "뉴턴", radian: "라디안", millimeter: "밀리미터", centimeter: "센티미터" },
  pt: { meter: "Metro", kilogram: "Quilograma", newton: "Newton", radian: "Radiano", millimeter: "Milímetro", centimeter: "Centímetro" },
  so: { meter: "Mitir", kilogram: "Kiilogaraam", newton: "Nuyuuton", radian: "Raadiyan", millimeter: "Milimitir", centimeter: "Sentimitir" },
  tr: { meter: "Metre", kilogram: "Kilogram", newton: "Newton", radian: "Radyan", millimeter: "Milimetre", centimeter: "Santimetre" },
  zh: { meter: "米", kilogram: "千克", newton: "牛顿", radian: "弧度", millimeter: "毫米", centimeter: "厘米" }
};
const prefixBlocks = {
  quetta: new Set(["es", "hi", "id", "ko", "tr", "zh"]),
  milli: new Set(["ar", "pt"]),
  centi: new Set(["pt"])
};

let passed = 0;
let blocked = 0;
let somaliHeld = 0;
const outputs = {};
for (const language of languages) {
  const seoData = { units: units[language], prefixes: prefixes[language] };
  outputs[language] = {};
  for (const id of candidates) {
    const actual = ucStep3cComposeCandidateUnitName({ id }, seoData, language);
    outputs[language][id] = actual;
    if (language === "so") {
      assert.equal(actual, null, `Somali must remain held: ${id}`);
      somaliHeld++;
      continue;
    }
    const prefixType = id === "quettameter" ? "quetta"
      : id === "square_millimeter" ? "milli"
      : id === "cubic_centimeter" ? "centi" : null;
    const shouldBlock = prefixType && prefixBlocks[prefixType].has(language);
    if (shouldBlock) {
      assert.equal(actual, null, `${language}/${id} must fail closed on prefix mismatch`);
      blocked++;
    } else {
      assert.equal(typeof actual, "string", `${language}/${id} should compose`);
      assert.ok(actual.length > 0);
      passed++;
    }
  }
}
assert.equal(passed, 51, "Expected 51 eligible candidate/locale combinations");
assert.equal(blocked, 9, "Expected nine prefix reconciliation blocks");
assert.equal(somaliHeld, 5, "Expected five Somali grammar-profile holds");

// Placeholder order and locale separators are explicit regression gates.
const expectedPerNames = {
  ar: "كيلوغرام لكل متر مكعب",
  de: "Kilogramm pro Kubikmeter",
  es: "Kilogramo por metro cúbico",
  fr: "Kilogramme par mètre cube",
  hi: "किलोग्राम प्रति घन मीटर",
  id: "Kilogram per meter kubik",
  it: "Chilogrammo al metro cubo",
  ja: "キログラム毎立方メートル",
  ko: "세제곱미터당 킬로그램",
  pt: "Quilograma por metro cúbico",
  tr: "Kilogram/metreküp",
  zh: "每立方米千克"
};
for (const [locale, expected] of Object.entries(expectedPerNames)) {
  assert.equal(outputs[locale].kilogram_per_cubic_meter, expected, `${locale}: CLDR per pattern`);
}
assert.equal(outputs.ko.newton_meter_per_radian, "라디안당 뉴턴⋅미터");
assert.equal(outputs.zh.newton_meter_per_radian, "每弧度牛顿⋅米");
assert.ok(outputs.es.newton_meter_per_radian.includes("-"));
assert.ok(outputs.pt.newton_meter_per_radian.includes("–"));
assert.equal(outputs.de.kilogram_per_cubic_meter, "Kilogramm pro Kubikmeter");
assert.equal(outputs.es.square_millimeter, "milímetro cuadrado");
const expectedCubicCentimeter = {
  ar: "سنتيمتر مكعب",
  de: "Kubikzentimeter",
  es: "centímetro cúbico",
  fr: "centimètre cube",
  hi: "घन सेंटीमीटर",
  id: "sentimeter kubik",
  it: "centimetro cubo",
  ja: "立方センチメートル",
  ko: "세제곱센티미터",
  tr: "santimetreküp",
  zh: "立方厘米"
};
for (const [locale, expected] of Object.entries(expectedCubicCentimeter)) {
  assert.equal(outputs[locale].cubic_centimeter, expected, `${locale}: preserve CLDR cubic-centimeter singular form`);
}
assert.equal(outputs.pt.cubic_centimeter, null, "Portuguese centi prefix mismatch must remain blocked");

console.log(`PASS: ${passed}/51 eligible candidate/locale compositions`);
console.log(`PASS: ${blocked}/9 prefix mismatches safely excluded`);
console.log(`PASS: ${somaliHeld}/5 Somali grammar-profile cases held`);
console.log("PASS: Korean/Chinese reversed per placeholders and locale times patterns");
console.log("PASS: CLDR singular power forms and exact millimeter/centimeter components");
