#!/usr/bin/env node
'use strict';

/**
 * Build the lightweight Universal Converter v1 data registry.
 *
 * This script executes src/app.js in an isolated Node vm with a deliberately
 * inert DOM. It does not modify src/app.js or invoke DOMContentLoaded handlers.
 * Output is written only to widget/data (or the --out directory).
 *
 * Usage from repository root:
 *   node TOOLING/build_widget_registry.js
 *   node TOOLING/build_widget_registry.js --root . --out widget/data
 *
 * Node.js 18+; no third-party dependencies.
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const EXPECTED_CATEGORY_IDS = [
  'length', 'area', 'volume', 'weight', 'temperature', 'time', 'speed',
  'pressure', 'energy', 'power', 'force', 'torque', 'electricity',
  'frequency', 'digital', 'angle', 'density', 'flow', 'fuel_economy',
  'radiation', 'chemistry', 'agriculture', 'cooking', 'astronomy',
  'engineering', 'scientific', 'currency'
];
const RATIO_CATEGORY_CONFIG = {
  density: { numeratorCategoryId: 'weight', denominatorCategoryId: 'volume' },
  flow: { numeratorCategoryId: 'volume', denominatorCategoryId: 'time' }
};
const CURRENCY_POLICY = {
  base: 'USD',
  schemaVersion: 2,
  pipelineWarningHours: 36,
  pipelineRefuseHours: 72,
  observationWarningDays: 5,
  observationRefuseDays: 7,
  futureRetrievedAllowedMinutes: 10,
  dateComparison: 'UTC calendar dates; negative ages clamp to zero',
  refuseOnMissingOrInvalidData: true,
  allowSeedFallback: false,
  allowBuiltinFallback: false,
  persistRatesBetweenVisits: false
};
const ELECTRICITY_DEFAULTS = { voltage: 120, current: 10, resistance: 12, hours: 1 };
const ELECTRICITY_CROSS_FAMILY_RULES = [
  { from: 'voltage', to: 'current', requires: ['resistance'] },
  { from: 'voltage', to: 'resistance', requires: ['current'] },
  { from: 'voltage', to: 'power', requires: ['current'] },
  { from: 'voltage', to: 'energy', requires: ['current', 'hours'] },
  { from: 'current', to: 'voltage', requires: ['resistance'] },
  { from: 'current', to: 'resistance', requires: ['voltage'] },
  { from: 'current', to: 'power', requires: ['voltage'] },
  { from: 'current', to: 'energy', requires: ['voltage', 'hours'] },
  { from: 'resistance', to: 'voltage', requires: ['current'] },
  { from: 'resistance', to: 'current', requires: ['voltage'] },
  { from: 'resistance', to: 'power', alternatives: [['current'], ['voltage']], preference: ['current', 'voltage'] },
  { from: 'resistance', to: 'energy', alternatives: [['current', 'hours'], ['voltage', 'hours']], preference: ['current', 'voltage'] },
  { from: 'power', to: 'voltage', requires: ['current'] },
  { from: 'power', to: 'current', requires: ['voltage'] },
  { from: 'power', to: 'resistance', requires: ['voltage'] },
  { from: 'power', to: 'energy', requires: ['hours'] },
  { from: 'energy', to: 'power', requires: ['hours'] }
];

function parseArgs(argv) {
  const out = { root: path.resolve(__dirname, '..'), output: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') out.root = path.resolve(argv[++i] || '.');
    else if (arg === '--out') out.output = path.resolve(argv[++i] || 'widget/data');
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  out.root = path.resolve(out.root);
  out.output = out.output || path.join(out.root, 'widget', 'data');
  return out;
}

function requireFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label} not found: ${filePath}`);
  }
}

function makeElement(id) {
  return {
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    style: Object.create(null),
    dataset: Object.create(null),
    classList: {
      add() {}, remove() {}, toggle() {}, contains() { return false; }
    },
    setAttribute() {}, getAttribute() { return null; }, hasAttribute() { return false; },
    appendChild() {}, addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    insertAdjacentElement() {}, focus() {}, click() {},
    scrollHeight: 0, offsetHeight: 0, childElementCount: 0,
    previousElementSibling: null
  };
}

function createAppVm(sourceText, filename = 'src/app.js') {
  const categoryAnchor = 'const categories = extendCategoriesForSeoPages(applyCustomUnits(buildCategories()));';
  if (!sourceText.includes(categoryAnchor)) {
    throw new Error('Required categories declaration anchor was not found in src/app.js. Source may have changed; do not guess an extraction point.');
  }

  const ratioHeader = 'function ratioUnits(numerators, denominators, joiner, dimension, definition) {';
  const ratioHeaderCount = sourceText.split(ratioHeader).length - 1;
  if (ratioHeaderCount !== 1) {
    throw new Error(`Expected exactly one ratioUnits declaration; found ${ratioHeaderCount}.`);
  }

  const instrumentedHeader = `${ratioHeader}\nif (dimension === 'density' || dimension === 'flow') {\n  globalThis.__UC_WIDGET_RATIO_CALLS__.push({\n    dimension, joiner, definition,\n    numeratorUnitIds: numerators.map((unit) => unit.id),\n    denominatorUnitIds: denominators.map((unit) => unit.id)\n  });\n}`;
  let patched = sourceText.replace(ratioHeader, instrumentedHeader);

  const ending = '}());';
  const endIndex = patched.lastIndexOf(ending);
  if (endIndex < 0) throw new Error('Could not find the application IIFE ending; refusing to instrument an unknown source structure.');
  const exportBlock = `\n// Read-only widget extraction hook inserted in the in-memory vm copy only.\nglobalThis.__UC_WIDGET_EXPORT__ = {\n  categories, convert, convertSpecial, convertFuel, convertElectricity,\n  cropScaledUnit, buildAliases,\n  setLanguage(value) { currentLanguageCode = value; },\n  setCropStandard(value) { cropStandardLb = value; },\n  setPrecision(value, notation) { state.precision = value; state.notation = notation || 'auto'; },\n  setContext(values) {\n    const map = { voltage: 'contextVoltage', current: 'contextCurrent', resistance: 'contextResistance', hours: 'contextHours' };\n    for (const [key, value] of Object.entries(values || {})) {\n      const id = map[key];\n      if (id) document.getElementById(id).value = String(value);\n    }\n  },\n  getCurrencyRatesUrl() { return CURRENCY_RATES_REMOTE_URL; },\n  getCurrencyAttributionUrl() { return CURRENCY_RATES_ATTRIBUTION_URL; },\n  getCurrencyFallbackRates() { return { ...currencyFallbackRates }; }\n};\n`;
  patched = patched.slice(0, endIndex) + exportBlock + patched.slice(endIndex);

  const elements = new Map();
  const getElement = (id) => {
    if (!elements.has(id)) elements.set(id, makeElement(id));
    return elements.get(id);
  };
  const document = {
    addEventListener() {}, removeEventListener() {},
    querySelectorAll() { return []; }, querySelector() { return null; },
    getElementById(id) { return getElement(id); },
    createElement(tag) { return makeElement(`created-${tag}`); },
    createTextNode(text) { return { textContent: String(text) }; },
    head: getElement('head'), body: getElement('body'),
    documentElement: getElement('documentElement'),
    title: 'Universal Converter audit harness', readyState: 'loading'
  };
  const window = {
    matchMedia(query) {
      return { matches: query.includes('min-width'), addEventListener() {}, addListener() {} };
    },
    addEventListener() {}, removeEventListener() {},
    setTimeout() { return 0; }, clearTimeout() {},
    requestAnimationFrame() {},
    location: { pathname: '/', search: '', hash: '', origin: 'https://www.theuniversalconverter.com/', href: 'https://www.theuniversalconverter.com/' },
    navigator: { onLine: true }
  };
  const sandbox = {
    document, window, navigator: window.navigator, location: window.location,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    console, URL, URLSearchParams, Intl, Date, Math, Set, Map, WeakMap, JSON,
    Array, Object, String, Number, Boolean, RegExp, Error, Promise, Symbol,
    parseInt, parseFloat, isNaN, isFinite, AbortController, TextEncoder,
    fetch: async () => { throw new Error('Network disabled in extraction harness'); },
    setTimeout() { return 0; }, clearTimeout() {}, requestAnimationFrame() {},
    performance: { now() { return 0; } },
    __UC_WIDGET_RATIO_CALLS__: []
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(patched, sandbox, { timeout: 30000, filename });
  if (!sandbox.__UC_WIDGET_EXPORT__ || !Array.isArray(sandbox.__UC_WIDGET_EXPORT__.categories)) {
    throw new Error('Application extraction hook did not produce categories.');
  }
  return { api: sandbox.__UC_WIDGET_EXPORT__, ratioCalls: sandbox.__UC_WIDGET_RATIO_CALLS__, sandbox, elements };
}

function toFamilyIds(categoryId, unit) {
  const ids = [unit.dimension || 'value'];
  // The source app treats reciprocal_centimeter as both energy and length
  // through convertSpecial(); represent both valid picker memberships.
  if (categoryId === 'scientific' && unit.special === 'wavenumber' && !ids.includes('length')) ids.push('length');
  return [...new Set(ids)];
}

function genericAliases(id, name, symbol) {
  const values = new Set([id, name, symbol, id.replace(/_/g, ' '), name.toLowerCase(), symbol.toLowerCase()]);
  const lowerName = name.toLowerCase();
  if (!lowerName.endsWith('s')) values.add(`${lowerName}s`);
  return [...values].filter(Boolean);
}

function serializeUnit(categoryId, unit, api) {
  const id = unit.id;
  const name = unit.name;
  const symbol = unit.symbol;
  const generic = genericAliases(id, name, symbol);
  const genericSet = new Set(generic);
  const sourceAliases = Array.isArray(unit.aliases) ? unit.aliases : [];
  const result = { i: id, n: name, s: symbol, d: unit.dimension || 'value' };
  if (sourceAliases.length === 0) {
    // fuel() intentionally creates an empty alias list; search still checks
    // id/name/symbol independently, but must not invent the aliases u() adds.
    result.z = 1;
  } else {
    const appDefaultAliases = Array.from(api.buildAliases(id, name, symbol, []));
    const defaultAliasSeeds = appDefaultAliases.filter((alias) => !genericSet.has(alias));
    const defaultSet = new Set(appDefaultAliases);
    const explicitAliases = sourceAliases.filter((alias) => !defaultSet.has(alias));
    if (defaultAliasSeeds.length) result.b = defaultAliasSeeds;
    if (explicitAliases.length) result.a = explicitAliases;
  }

  // Compact record keys are documented in categories.json. Aliases are split
  // into default-built aliases (generic + b), explicit additions (a), or z=1
  // for source units whose aliases array is intentionally empty.
  if (categoryId !== 'currency') {
    if (!Number.isFinite(unit.factor)) throw new Error(`Non-finite or missing factor: ${categoryId}/${unit.id}`);
    result.f = unit.factor;
  }
  if (unit.mode !== undefined) result.m = unit.mode;
  if (unit.special !== undefined) result.x = unit.special;
  if (unit.cropBushel) result.c = 1;
  if (unit.definition) result.t = unit.definition;
  return result;
}


function sameStringArray(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

function titleCase(value) {
  return String(value).replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function buildFamilies(category, units) {
  if (!['multi', 'electricity'].includes(category.type)) return [];
  const counts = new Map();
  for (const unit of units) {
    for (const familyId of toFamilyIds(category.id, unit)) {
      counts.set(familyId, (counts.get(familyId) || 0) + 1);
    }
  }
  const defaultUnit = units.find((unit) => unit.id === category.defaultFrom);
  const defaultFamilies = defaultUnit ? toFamilyIds(category.id, defaultUnit) : [];
  return [...counts.entries()]
    .map(([id, unitCount]) => ({ id, label: titleCase(id.replace(/_/g, ' ')), unitCount }))
    .sort((a, b) => {
      const aDefault = defaultFamilies.includes(a.id) ? 1 : 0;
      const bDefault = defaultFamilies.includes(b.id) ? 1 : 0;
      return bDefault - aDefault || b.unitCount - a.unitCount || a.id.localeCompare(b.id);
    });
}

function makeCategoryMeta(category, unitCount, families) {
  const result = {
    id: category.id,
    name: category.name,
    description: category.description,
    type: category.type,
    defaultFrom: category.defaultFrom,
    defaultTo: category.defaultTo,
    note: category.note,
    unitCount
  };
  if (families.length) {
    result.families = families;
    result.defaultFamilyId = families.find((family) => family.id === (category.units.find((u) => u.id === category.defaultFrom)?.dimension || 'value'))?.id || families[0].id;
  }
  return result;
}

function jsonBytes(value) {
  return Buffer.byteLength(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
function gzipBytes(value) {
  // Measure the exact pretty-printed JSON bytes written by writeJson().
  return zlib.gzipSync(Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8'), { level: 9 }).length;
}
function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function generate({ root, output }) {
  const sourcePath = path.join(root, 'src', 'app.js');
  const cnamePath = path.join(root, 'CNAME');
  requireFile(sourcePath, 'Source file');
  requireFile(cnamePath, 'CNAME file');
  const sourceText = fs.readFileSync(sourcePath, 'utf8');
  const sourceSha256 = crypto.createHash('sha256').update(sourceText).digest('hex');
  const domain = fs.readFileSync(cnamePath, 'utf8').trim().toLowerCase();
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    throw new Error(`CNAME must contain one bare hostname; found: ${JSON.stringify(domain)}`);
  }
  const origin = `https://${domain}`;
  const { api, ratioCalls } = createAppVm(sourceText, sourcePath);
  const categories = api.categories;
  const foundIds = categories.map((category) => category.id);
  if (JSON.stringify(foundIds) !== JSON.stringify(EXPECTED_CATEGORY_IDS)) {
    throw new Error(`Category inventory mismatch. Expected ${EXPECTED_CATEGORY_IDS.join(', ')}; found ${foundIds.join(', ')}.`);
  }
  if (categories.length !== 27) throw new Error(`Expected 27 categories, found ${categories.length}.`);

  const outDir = path.resolve(output);
  fs.mkdirSync(outDir, { recursive: true });
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const indexCategories = [];
  const stats = [];
  const ratioDescriptors = new Map();

  for (const ratioId of Object.keys(RATIO_CATEGORY_CONFIG)) {
    const call = ratioCalls.find((item) => item.dimension === ratioId);
    const category = categoryById.get(ratioId);
    if (!call || !category) throw new Error(`Missing ratio instrumentation for ${ratioId}.`);
    const config = RATIO_CATEGORY_CONFIG[ratioId];
    const numeratorCategory = categoryById.get(config.numeratorCategoryId);
    const denominatorCategory = categoryById.get(config.denominatorCategoryId);
    if (!numeratorCategory || !denominatorCategory) throw new Error(`Missing base category for ${ratioId}.`);
    const numeratorById = new Map(numeratorCategory.units.map((unit) => [unit.id, unit]));
    const denominatorById = new Map(denominatorCategory.units.map((unit) => [unit.id, unit]));
    const expectedGeneratedIds = new Set();
    for (const topId of call.numeratorUnitIds) {
      if (!numeratorById.has(topId)) throw new Error(`${ratioId}: numerator ${topId} missing from ${config.numeratorCategoryId}.`);
      for (const bottomId of call.denominatorUnitIds) {
        if (!denominatorById.has(bottomId)) throw new Error(`${ratioId}: denominator ${bottomId} missing from ${config.denominatorCategoryId}.`);
        expectedGeneratedIds.add(`${topId}_per_${bottomId}`);
      }
    }
    const extraUnits = category.units.filter((unit) => !expectedGeneratedIds.has(unit.id)).map((unit) => serializeUnit(ratioId, unit, api));
    const descriptor = {
      schemaVersion: 1,
      derivation: {
        type: 'cartesian-ratio-units',
        numeratorCategoryId: config.numeratorCategoryId,
        denominatorCategoryId: config.denominatorCategoryId,
        numeratorUnitIds: call.numeratorUnitIds,
        denominatorUnitIds: call.denominatorUnitIds,
        joiner: call.joiner,
        dimension: ratioId,
        definition: call.definition,
        idTemplate: '{numeratorId}_per_{denominatorId}',
        nameTemplate: '{numeratorName} per {denominatorName}',
        symbolTemplate: '{numeratorSymbol}/{denominatorSymbol}',
        factorRule: 'numerator.factor / denominator.factor',
        aliasesRule: 'source-buildAliases(id, name, symbol, [])',
        expectedGeneratedCount: expectedGeneratedIds.size,
        extras: extraUnits
      }
    };
    if (expectedGeneratedIds.size + extraUnits.length !== category.units.length) {
      throw new Error(`${ratioId}: ratio reconstruction count mismatch.`);
    }
    ratioDescriptors.set(ratioId, descriptor);
    writeJson(path.join(outDir, `${ratioId}.json`), descriptor);
    stats.push({ id: ratioId, units: category.units.length, kind: 'ratio-descriptor', rawBytes: jsonBytes(descriptor), gzipBytes: gzipBytes(descriptor) });
  }

  for (const category of categories) {
    if (RATIO_CATEGORY_CONFIG[category.id]) continue;
    const units = category.units.map((unit) => serializeUnit(category.id, unit, api));
    const families = buildFamilies(category, category.units);
    const meta = makeCategoryMeta(category, units.length, families);
    const payload = {
      schemaVersion: 1,
      units
    };
    const familyOverrides = {};
    if (['multi', 'electricity'].includes(category.type)) {
      for (const unit of category.units) {
        const derived = [unit.dimension || 'value'];
        const actual = toFamilyIds(category.id, unit);
        if (!sameStringArray(actual, derived)) familyOverrides[unit.id] = actual;
      }
    }
    if (Object.keys(familyOverrides).length) payload.familyOverrides = familyOverrides;
    if (category.id === 'agriculture') {
      const cropUnits = units.filter((unit) => unit.c === 1);
      const expectedCropIds = ['bushel_per_acre', 'bushel_wheat_soy'];
      if (JSON.stringify(cropUnits.map((unit) => unit.i).sort()) !== JSON.stringify(expectedCropIds.sort())) {
        throw new Error(`Agriculture cropBushel inventory changed: ${cropUnits.map((unit) => unit.i).join(', ')}`);
      }
      payload.cropStandard = {
        defaultPoundsPerBushel: 60,
        options: [
          { poundsPerBushel: 56, label: 'Shelled corn' },
          { poundsPerBushel: 60, label: 'Wheat and soybeans' }
        ],
        factorRule: 'unit.factor / 60 * selectedPoundsPerBushel',
        appliesOnlyToFlaggedUnits: true
      };
    }
    if (category.id === 'electricity') {
      payload.electricity = {
        contextDefaults: ELECTRICITY_DEFAULTS,
        sameFamilyConversion: 'direct-factor',
        crossFamilyRules: ELECTRICITY_CROSS_FAMILY_RULES,
        crossFamilyRuleCount: ELECTRICITY_CROSS_FAMILY_RULES.length,
        neverComputableFamilyPairs: 93,
        defaultsNotice: 'Using default values; adjust to match your calculation.',
        inputValidation: 'Each required context value must be finite and greater than zero.',
        precedence: { resistanceToPower: 'current overrides voltage when both are present', resistanceToEnergy: 'current overrides voltage when both are present' }
      };
    }
    if (category.id === 'currency') {
      if (units.some((unit) => Object.prototype.hasOwnProperty.call(unit, 'factor'))) {
        throw new Error('Currency output must not contain exchange-rate factors.');
      }
      payload.currency = {
        ratesUrl: api.getCurrencyRatesUrl(),
        attributionUrl: api.getCurrencyAttributionUrl(),
        rateSchemaVersion: CURRENCY_POLICY.schemaVersion,
        freshnessPolicy: CURRENCY_POLICY,
        rateFieldsUsed: ['rates', 'retrieved_at', 'observation_date', 'meta.date', 'meta.status', 'meta.flags', 'meta.fixed_units_per_eur'],
        ignoredFields: ['providers'],
        sourceMode: 'blended-reference-rates-only',
        fallbackPolicy: 'never-use-seed-or-builtin-rates',
        persistence: 'do-not-store-rates-between-visits'
      };
    }
    writeJson(path.join(outDir, `${category.id}.json`), payload);
    stats.push({ id: category.id, units: units.length, kind: 'category', rawBytes: jsonBytes(payload), gzipBytes: gzipBytes(payload) });
    indexCategories.push({
      ...meta,
      dataFile: `${category.id}.json`,
      dataKind: 'units'
    });
  }

  for (const ratioId of Object.keys(RATIO_CATEGORY_CONFIG)) {
    const category = categoryById.get(ratioId);
    const meta = makeCategoryMeta(category, category.units.length, []);
    indexCategories.push({
      ...meta,
      dataFile: `${ratioId}.json`,
      dataKind: 'ratio-descriptor'
    });
  }
  // Preserve the source app's category order in the public index.
  const categoryOrder = new Map(EXPECTED_CATEGORY_IDS.map((id, index) => [id, index]));
  indexCategories.sort((a, b) => categoryOrder.get(a.id) - categoryOrder.get(b.id));

  const categoriesIndex = {
    schemaVersion: 1,
    origin,
    unitRecordSchema: {
      keys: { i: 'id', n: 'name', s: 'symbol', f: 'factor (omitted for currency)', d: 'dimension', m: 'mode', x: 'special', c: 'cropBushel flag', b: 'built-in dictionary alias additions', a: 'unit-specific alias additions', t: 'definition', z: 'source aliases intentionally empty' },
      aliases: 'When z=1 use no aliases; otherwise rebuild generic aliases from id/name/symbol, then append b and a. Search id/name/symbol separately; do not treat symbols as unique identifiers.',
      familyMembership: 'Use dimension as the default family; category files may provide familyOverrides keyed by unit id.',
      identity: 'Use the pair (category id, unit id) as the stable identity; symbols are not unique.'
    },
    source: {
      file: 'src/app.js',
      sha256: sourceSha256,
      extraction: 'Node vm with inert DOM; source file evaluated without DOMContentLoaded callbacks'
    },
    categoryCount: categories.length,
    categories: indexCategories
  };
  writeJson(path.join(outDir, 'categories.json'), categoriesIndex);
  const indexStats = { id: 'categories-index', units: 0, kind: 'index', rawBytes: jsonBytes(categoriesIndex), gzipBytes: gzipBytes(categoriesIndex) };

  const totalCategoryGzip = stats.reduce((sum, item) => sum + item.gzipBytes, 0);
  const maxCategory = stats.reduce((max, item) => item.gzipBytes > max.gzipBytes ? item : max, stats[0]);
  const allJsonFiles = ['categories.json', ...stats.map((item) => `${item.id}.json`)];
  const report = {
    root,
    sourcePath,
    sourceSha256,
    cname: domain,
    origin,
    categoryCount: categories.length,
    categoryDataFiles: stats.length,
    dataFilesIncludingIndex: allJsonFiles.length,
    totalUnitsInSourceCategories: categories.reduce((sum, category) => sum + category.units.length, 0),
    currencyUnitCount: categoryById.get('currency').units.length,
    currencyFactorsOmitted: true,
    cropBushelUnitIds: categoryById.get('agriculture').units.filter((unit) => unit.cropBushel).map((unit) => unit.id),
    ratioCategories: Object.fromEntries(Object.entries(RATIO_CATEGORY_CONFIG).map(([id, cfg]) => [id, {
      numeratorCategoryId: cfg.numeratorCategoryId,
      denominatorCategoryId: cfg.denominatorCategoryId,
      numeratorCount: ratioDescriptors.get(id).derivation.numeratorUnitIds.length,
      denominatorCount: ratioDescriptors.get(id).derivation.denominatorUnitIds.length,
      generatedCount: ratioDescriptors.get(id).derivation.expectedGeneratedCount,
      extras: ratioDescriptors.get(id).derivation.extras.length,
      categoryUnitCount: categoryById.get(id).units.length
    }])),
    crossFamilyElectricityRuleCount: ELECTRICITY_CROSS_FAMILY_RULES.length,
    files: stats.map(({ id, units, kind, rawBytes, gzipBytes }) => ({ id, units, kind, rawBytes, gzipBytes })),
    index: indexStats,
    sumOfCategoryFileGzipBytes: totalCategoryGzip,
    maxCategoryFileGzip: maxCategory,
    gzipBytesIncludingIndex: totalCategoryGzip + indexStats.gzipBytes,
    outputDirectory: outDir
  };
  return report;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write('Usage: node TOOLING/build_widget_registry.js [--root <repository-root>] [--out <output-directory>]\n');
    return;
  }
  const report = generate(args);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

module.exports = {
  EXPECTED_CATEGORY_IDS,
  RATIO_CATEGORY_CONFIG,
  CURRENCY_POLICY,
  ELECTRICITY_DEFAULTS,
  ELECTRICITY_CROSS_FAMILY_RULES,
  createAppVm,
  generate,
  toFamilyIds
};

if (require.main === module) {
  try { main(); }
  catch (error) {
    process.stderr.write(`Widget registry generation failed: ${error.stack || error.message}\n`);
    process.exitCode = 1;
  }
}
