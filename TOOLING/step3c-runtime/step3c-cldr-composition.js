/* Universal Converter Step 3C — constrained CLDR unit composition.
 * Scope: quettameter, square_millimeter, cubic_centimeter,
 *        kilogram_per_cubic_meter, newton_meter_per_radian.
 * Exact locale dictionary entries remain higher priority in getUnitDisplayName.
 * Display-name API returns singular unit labels, so power patterns prefer CLDR count-one.
 * Somali is deliberately omitted: no CLDR grammar profile was registered.
 */
const UC_STEP3C_CLDR_RULES = Object.freeze({
  ar: {
    prefixes: { quetta: "كويتا{0}", centi: "سنتي{0}", milli: "ملّي{0}" },
    per: "{0} لكل {1}", times: "{0}⋅{1}",
    power2: { one: "{0} مربّع", feminineOne: "{0} مربّعة", other: "{0} مربّع", feminineOther: "{0} مربّعة" },
    power3: { one: "{0} مكعّب", feminineOne: "{0} مكعّبة", other: "{0} مكعّب", feminineOther: "{0} مكعّبة" },
    cubicMeter: "متر مكعب", cubicCentimeter: "سنتيمتر مكعب",
    genders: { meter: "masculine", kilogram: "masculine", newton: "masculine", radian: "masculine" }
  },
  de: {
    prefixes: { quetta: "Quetta{0}", centi: "Zenti{0}", milli: "Milli{0}" },
    per: "{0} pro {1}", times: "{0}⋅{1}",
    power2: { one: "Quadrat{0}", other: "Quadrat{0}" }, power3: { one: "Kubik{0}", other: "Kubik{0}" },
    cubicMeter: "Kubikmeter", cubicCentimeter: "Kubikzentimeter",
    genders: { meter: "masculine", kilogram: "neuter", newton: "neuter", radian: "masculine" }
  },
  es: {
    prefixes: { quetta: "quetta{0}", centi: "centi{0}", milli: "mili{0}" },
    per: "{0} por {1}", times: "{0}-{1}",
    power2: { one: "{0} cuadrado", feminineOne: "{0} cuadrada", other: "{0} cuadrados", feminineOther: "{0} cuadradas" },
    power3: { one: "{0} cúbico", feminineOne: "{0} cúbica", other: "{0} cúbicos", feminineOther: "{0} cúbicas" },
    cubicMeter: "metro cúbico", cubicCentimeter: "centímetro cúbico",
    genders: { meter: "masculine", kilogram: "masculine", newton: "masculine", radian: "masculine" }
  },
  fr: {
    prefixes: { quetta: "quetta{0}", centi: "centi{0}", milli: "milli{0}" },
    per: "{0} par {1}", times: "{0}-{1}",
    power2: { one: "{0} carré", feminineOne: "{0} carrée", other: "{0} carrés", feminineOther: "{0} carrées" },
    power3: { one: "{0} cube", feminineOne: "{0} cube", other: "{0} cubes", feminineOther: "{0} cubes" },
    cubicMeter: "mètre cube", cubicCentimeter: "centimètre cube",
    genders: { meter: "masculine", kilogram: "masculine", newton: "masculine", radian: "masculine" }
  },
  hi: {
    prefixes: { quetta: "Q {0}", centi: "सेंटी{0}", milli: "मिली{0}" },
    per: "{0} प्रति {1}", times: "{0}⋅{1}",
    power2: { one: "वर्ग {0}", other: "वर्ग {0}" }, power3: { one: "घन {0}", other: "घन {0}" },
    cubicMeter: "घन मीटर", cubicCentimeter: "घन सेंटीमीटर",
    genders: { meter: "masculine", kilogram: "masculine", newton: "masculine", radian: "masculine" }
  },
  id: {
    prefixes: { quetta: "quetta{0}", centi: "senti{0}", milli: "mili{0}" },
    per: "{0} per {1}", times: "{0}⋅{1}",
    power2: { one: "{0} persegi", other: "{0} persegi" }, power3: { one: "{0} kubik", other: "{0} kubik" },
    cubicMeter: "meter kubik", cubicCentimeter: "sentimeter kubik",
    genders: {}
  },
  it: {
    prefixes: { quetta: "quetta{0}", centi: "centi{0}", milli: "milli{0}" },
    per: "{0} al {1}", times: "{0} {1}",
    power2: { one: "{0} quadrato", feminineOne: "{0} quadrata", other: "{0} quadrati", feminineOther: "{0} quadrate" },
    power3: { one: "{0} cubo", feminineOne: "{0} cubica", other: "{0} cubi", feminineOther: "{0} cubiche" },
    cubicMeter: "metro cubo", cubicCentimeter: "centimetro cubo",
    genders: { meter: "masculine", kilogram: "masculine", newton: "masculine", radian: "masculine" }
  },
  ja: {
    prefixes: { quetta: "クエタ{0}", centi: "センチ{0}", milli: "ミリ{0}" },
    per: "{0}毎{1}", times: "{0}⋅{1}",
    power2: { one: "平方{0}", other: "平方{0}" }, power3: { one: "立方{0}", other: "立方{0}" },
    cubicMeter: "立方メートル", cubicCentimeter: "立方センチメートル",
    genders: {}
  },
  ko: {
    prefixes: { quetta: "퀘타{0}", centi: "센티{0}", milli: "밀리{0}" },
    per: "{1}당 {0}", times: "{0}⋅{1}",
    power2: { one: "제곱{0}", other: "제곱{0}" }, power3: { one: "세제곱{0}", other: "세제곱{0}" },
    cubicMeter: "세제곱미터", cubicCentimeter: "세제곱센티미터",
    genders: {}
  },
  pt: {
    prefixes: { quetta: "quetta{0}", centi: "centí{0}", milli: "milí{0}" },
    per: "{0} por {1}", times: "{0}–{1}",
    power2: { one: "{0} quadrado", feminineOne: "{0} quadrada", other: "{0} quadrados", feminineOther: "{0} quadradas" },
    power3: { one: "{0} cúbico", feminineOne: "{0} cúbica", other: "{0} cúbicos", feminineOther: "{0} cúbicas" },
    cubicMeter: "metro cúbico", cubicCentimeter: "centímetro cúbico",
    genders: { meter: "masculine", kilogram: "masculine", newton: "masculine", radian: "masculine" }
  },
  tr: {
    prefixes: { quetta: "quetta{0}", centi: "santi{0}", milli: "mili{0}" },
    per: "{0}/{1}", times: "{0}⋅{1}",
    power2: { one: "{0}kare", other: "{0}kare" }, power3: { one: "{0}küp", other: "{0}küp" },
    cubicMeter: "metreküp", cubicCentimeter: "santimetreküp",
    genders: {}
  },
  zh: {
    prefixes: { quetta: "昆{0}", centi: "厘{0}", milli: "毫{0}" },
    per: "每{1}{0}", times: "{0}⋅{1}",
    power2: { one: "平方{0}", other: "平方{0}" }, power3: { one: "立方{0}", other: "立方{0}" },
    cubicMeter: "立方米", cubicCentimeter: "立方厘米",
    genders: {}
  }
});

const UC_STEP3C_CANDIDATE_IDS = new Set([
  "quettameter",
  "square_millimeter",
  "cubic_centimeter",
  "kilogram_per_cubic_meter",
  "newton_meter_per_radian"
]);

function ucStep3cApplyPattern(pattern, values) {
  if (typeof pattern !== "string" || !pattern) return null;
  let result = pattern;
  for (const [slot, value] of Object.entries(values)) {
    const token = `{${slot}}`;
    if (typeof value !== "string" || !result.includes(token)) return null;
    result = result.split(token).join(value);
  }
  return /\{[01]\}/.test(result) ? null : result;
}

function ucStep3cComposeCandidateUnitName(unit, seoData, languageCode) {
  if (!unit || !UC_STEP3C_CANDIDATE_IDS.has(unit.id) || !seoData) return null;
  const rule = UC_STEP3C_CLDR_RULES[languageCode];
  if (!rule) return null;

  // Keep the exact 9 reviewed prefix disagreements out of the 51-candidate
  // install scope, even where an inner unit also has a curated translation.
  const candidatePrefix = unit.id === "quettameter" ? "quetta"
    : unit.id === "square_millimeter" ? "milli"
    : unit.id === "cubic_centimeter" ? "centi" : null;
  if (candidatePrefix) {
    const prefixPattern = rule.prefixes && rule.prefixes[candidatePrefix];
    const dictionaryPrefix = seoData.prefixes && seoData.prefixes[candidatePrefix];
    if (typeof prefixPattern !== "string" || typeof dictionaryPrefix !== "string") return null;
    if (prefixPattern.split("{0}").length !== 2 || prefixPattern.replace("{0}", "") !== dictionaryPrefix) return null;
  }

  function resolve(id, depth) {
    if (!id || depth > 8) return null;

    // Preserve any already-curated component translation before deriving it.
    const exact = seoData.units && seoData.units[id];
    if (typeof exact === "string" && exact) {
      return { name: exact, gender: (rule.genders && rule.genders[id]) || null };
    }

    // CLDR contains precomposed long-name records for cubic meters and cubic
    // centimeters in every locale in this Step 3C scope. Use their singular
    // locale forms rather than reverse-engineering them from power patterns.
    if (id === "cubic_meter" && rule.cubicMeter) {
      return { name: rule.cubicMeter, gender: (rule.genders && rule.genders.meter) || null };
    }
    if (id === "cubic_centimeter" && rule.cubicCentimeter) {
      return { name: rule.cubicCentimeter, gender: null };
    }

    const perMatch = id.match(/^(.+?)_per_(.+)$/);
    if (perMatch) {
      const numerator = resolve(perMatch[1], depth + 1);
      const denominator = resolve(perMatch[2], depth + 1);
      if (!numerator || !denominator) return null;
      const name = ucStep3cApplyPattern(rule.per, { 0: numerator.name, 1: denominator.name });
      return name ? { name, gender: numerator.gender } : null;
    }

    const powerMatch = id.match(/^(square|cubic)_(.+)$/);
    if (powerMatch) {
      const base = resolve(powerMatch[2], depth + 1);
      if (!base) return null;
      const forms = powerMatch[1] === "square" ? rule.power2 : rule.power3;
      if (!forms) return null;
      // getUnitDisplayName supplies a singular unit label (the locale files
      // use labels such as "Metro cuadrado"), so prefer CLDR count-one.
      // East Asian/Indonesian/Turkish patterns are invariant and share one/other.
      const pattern = base.gender === "feminine"
        ? (forms.feminineOne || forms.feminineOther || forms.one || forms.other)
        : (forms.one || forms.other);
      const name = ucStep3cApplyPattern(pattern, { 0: base.name.toLowerCase() });
      return name ? { name, gender: base.gender } : null;
    }

    if (id === "newton_meter") {
      const force = resolve("newton", depth + 1);
      const length = resolve("meter", depth + 1);
      if (!force || !length) return null;
      const name = ucStep3cApplyPattern(rule.times, { 0: force.name, 1: length.name });
      return name ? { name, gender: force.gender } : null;
    }

    for (const prefix of ["quetta", "centi", "milli"]) {
      if (!id.startsWith(prefix)) continue;
      const pattern = rule.prefixes && rule.prefixes[prefix];
      const dictionaryPrefix = seoData.prefixes && seoData.prefixes[prefix];
      if (typeof pattern !== "string" || typeof dictionaryPrefix !== "string") return null;
      const token = "{0}";
      if (pattern.split(token).length !== 2) return null;
      // Prefix reconciliation is fail-closed: do not apply CLDR when the
      // existing locale dictionary stem disagrees with the CLDR stem.
      const cldrStem = pattern.replace(token, "");
      if (dictionaryPrefix !== cldrStem) return null;
      const base = resolve(id.slice(prefix.length), depth + 1);
      if (!base) return null;
      // CLDR prefix patterns compose with the base unit's lowercase stem.
      const name = ucStep3cApplyPattern(pattern, { 0: base.name.toLowerCase() });
      return name ? { name, gender: base.gender } : null;
    }

    return null;
  }

  const result = resolve(unit.id, 0);
  return result && result.name ? result.name : null;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    UC_STEP3C_CLDR_RULES,
    UC_STEP3C_CANDIDATE_IDS,
    ucStep3cComposeCandidateUnitName
  };
}
