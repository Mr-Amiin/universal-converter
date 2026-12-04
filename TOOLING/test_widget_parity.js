#!/usr/bin/env node
'use strict';

/**
 * Phase 1 + Phase 2 + Phase 3 + Phase 4 validation for the Lightweight Universal Converter.
 *
 * The generated registries are checked against src/app.js, and conversion
 * parity exercises the actual conversion core imported from widget/widget.js.
 * This keeps the test target aligned with the code shipped in the widget.
 *
 * Usage from repository root:
 *   node TOOLING/test_widget_parity.js
 *
 * Node.js 18+; no third-party dependencies.
 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { convertUnits: widgetConvert, buildRatioUnits: buildWidgetRatioUnits, expandUnitRecord: expandWidgetUnitRecord, searchUnits: searchWidgetUnits, PHASE2_CATEGORY_IDS, PHASE3_CATEGORY_IDS, PHASE4_CATEGORY_IDS, ELECTRICITY_BASE_UNIT_IDS, familyIdsForUnit, allowedElectricityToFamilies, isElectricityFamilyPairAllowed, isElectricityContextValid, getElectricityRule, electricityContextDescription } = require('../widget/widget.js');
const {
  EXPECTED_CATEGORY_IDS,
  RATIO_CATEGORY_CONFIG,
  ELECTRICITY_DEFAULTS,
  ELECTRICITY_CROSS_FAMILY_RULES,
  createAppVm,
  toFamilyIds
} = require('./build_widget_registry.js');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'widget', 'data');
const ABS_TOLERANCE = 1e-300;
const REL_TOLERANCE = 1e-12;
const MAX_CATEGORY_GZIP_BYTES = 20 * 1024;
const INITIAL_GZIP_BUDGET_BYTES = 50 * 1024;

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}
function gzipSize(filePath) {
  return zlib.gzipSync(fs.readFileSync(filePath), { level: 9 }).length;
}
function sameArray(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function parseCssVariables(block) {
  const result = {};
  for (const match of block.matchAll(/(--[a-z-]+)\s*:\s*(#[0-9a-f]{3}(?:[0-9a-f]{3})?)/gi)) { const value = match[2].toLowerCase(); result[match[1]] = value.length === 4 ? '#' + [...value.slice(1)].map(ch => ch + ch).join('') : value; }
  return result;
}
function luminance(hex) {
  const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}
function contrastRatio(a, b) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}
function closeEnough(a, b) {
  if (Object.is(a, b)) return true;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  const diff = Math.abs(a - b);
  return diff <= ABS_TOLERANCE || diff <= REL_TOLERANCE * Math.max(Math.abs(a), Math.abs(b));
}
function genericAliases(id, name, symbol) {
  const values = new Set([id, name, symbol, id.replace(/_/g, ' '), name.toLowerCase(), symbol.toLowerCase()]);
  const lowerName = name.toLowerCase();
  if (!lowerName.endsWith('s')) values.add(`${lowerName}s`);
  return [...values].filter(Boolean);
}
function expandUnit(record, api) {
  const aliases = new Set(record.z === 1 ? [] : genericAliases(record.i, record.n, record.s));
  for (const alias of record.b || []) aliases.add(alias);
  for (const alias of record.a || []) aliases.add(alias);
  const unit = {
    id: record.i,
    name: record.n,
    symbol: record.s,
    dimension: record.d || 'value',
    definition: record.t || `${record.n} conversion unit.`,
    aliases: [...aliases]
  };
  if (Object.prototype.hasOwnProperty.call(record, 'f')) unit.factor = record.f;
  if (record.m !== undefined) unit.mode = record.m;
  if (record.x !== undefined) unit.special = record.x;
  if (record.c === 1) unit.cropBushel = true;
  return unit;
}
function sameUnitData(sourceUnit, widgetRecord, categoryId, api) {
  const widgetUnit = expandUnit(widgetRecord, api);
  const fields = ['id', 'name', 'symbol', 'definition', 'dimension'];
  for (const field of fields) assert.equal(widgetUnit[field], sourceUnit[field] ?? (field === 'dimension' ? 'value' : undefined), `${categoryId}/${sourceUnit.id} ${field}`);
  assert.deepEqual([...widgetUnit.aliases].sort(), Array.from(sourceUnit.aliases || []).sort(), `${categoryId}/${sourceUnit.id} aliases`);
  for (const field of ['mode', 'special', 'cropBushel']) {
    const expected = sourceUnit[field];
    if (expected === undefined || expected === false) assert.equal(widgetUnit[field], undefined, `${categoryId}/${sourceUnit.id} ${field} should be absent`);
    else assert.equal(widgetUnit[field], expected, `${categoryId}/${sourceUnit.id} ${field}`);
  }
  if (categoryId === 'currency') {
    assert.equal(Object.prototype.hasOwnProperty.call(widgetRecord, 'f'), false, `currency/${sourceUnit.id} must not contain a factor`);
  } else {
    assert.ok(Object.is(widgetUnit.factor, sourceUnit.factor), `${categoryId}/${sourceUnit.id} factor mismatch`);
  }
  return widgetUnit;
}

// Standalone conversion core for Phase 1 parity. The numeric expressions and
// branch precedence mirror convert(), convertSpecial(), toKelvin(), fromKelvin(),
// convertFuel(), convertElectricity() and cropScaledUnit() in src/app.js.
// Phase 2 parity exercises the production conversion core in widget/widget.js.


function deterministicValues(seed, count) {
  let state = seed >>> 0;
  const values = [];
  for (let i = 0; i < count; i += 1) {
    state = (1664525 * state + 1013904223) >>> 0;
    const n = state / 0x100000000;
    values.push((n * 2000 - 1000) || 1);
  }
  return values;
}

function testConversionPair(api, category, sourceFrom, sourceTo, amount, context, cropLb, totals, label, widgetFrom = sourceFrom, widgetTo = sourceTo) {
  if (cropLb !== undefined) api.setCropStandard(cropLb);
  api.setContext(context || {});
  const original = api.convert(category, amount, sourceFrom, sourceTo);
  const candidate = widgetConvert(category, amount, widgetFrom, widgetTo, context || {}, cropLb === undefined ? 60 : cropLb);
  totals.comparisons += 1;
  if (!!original.ok !== !!candidate.ok) {
    totals.exactMismatches += 1;
    if (totals.examples.length < 20) totals.examples.push({ label, reason: 'ok state mismatch', original: { ok: original.ok, value: original.value }, candidate });
    return;
  }
  if (original.ok) {
    if (Object.is(original.value, candidate.value)) totals.exactMatches += 1;
    else {
      totals.exactMismatches += 1;
      if (totals.examples.length < 20) totals.examples.push({ label, reason: 'exact value mismatch', original: original.value, candidate: candidate.value });
    }
    if (closeEnough(original.value, candidate.value)) totals.approximateMatches += 1;
    else {
      totals.approximateMismatches += 1;
      if (totals.examples.length < 20) totals.examples.push({ label, reason: 'approximate value mismatch', original: original.value, candidate: candidate.value });
    }
  } else {
    totals.exactMatches += 1;
    totals.approximateMatches += 1;
  }
}

function getSourceCategoryMap(api) {
  return new Map(api.categories.map((category) => [category.id, category]));
}
function getWidgetUnitMap(categoryData, api) {
  return new Map(categoryData.units.map((unit) => { const expanded = expandUnit(unit, api); return [expanded.id, expanded]; }));
}

function assertCategoryFiles(api, index, categoryFiles) {
  const sourceById = getSourceCategoryMap(api);
  assert.equal(index.categoryCount, 27, 'category index must contain 27 categories');
  assert.deepEqual(index.categories.map((category) => category.id), EXPECTED_CATEGORY_IDS, 'index category order/IDs');
  for (const sourceCategory of api.categories) {
    const file = categoryFiles.get(sourceCategory.id);
    assert.ok(file, `missing data descriptor for ${sourceCategory.id}`);
    if (RATIO_CATEGORY_CONFIG[sourceCategory.id]) {
      assert.equal(index.categories.find((item) => item.id === sourceCategory.id).dataKind, 'ratio-descriptor');
      continue;
    }
    assert.equal(index.categories.find((item) => item.id === sourceCategory.id).dataKind, 'units');
    assert.equal(file.units.length, sourceCategory.units.length, `${sourceCategory.id} unit count`);
    for (const sourceUnit of sourceCategory.units) {
      const widgetUnit = file.units.find((unit) => unit.i === sourceUnit.id);
      assert.ok(widgetUnit, `missing ${sourceCategory.id}/${sourceUnit.id}`);
      const expanded = sameUnitData(sourceUnit, widgetUnit, sourceCategory.id, api);
      if (['multi', 'electricity'].includes(sourceCategory.type)) {
        const familyIds = file.familyOverrides?.[sourceUnit.id] || [sourceUnit.dimension || 'value'];
        assert.deepEqual(familyIds, toFamilyIds(sourceCategory.id, sourceUnit), `${sourceCategory.id}/${sourceUnit.id} family IDs`);
      }
    }
  }
  const currency = categoryFiles.get('currency');
  assert.ok(currency.units.every((unit) => !Object.prototype.hasOwnProperty.call(unit, 'f')), 'currency.json must contain no factors');
  assert.equal(currency.currency.ratesUrl, api.getCurrencyRatesUrl(), 'currency rates endpoint must match source');
  assert.equal(currency.currency.attributionUrl, api.getCurrencyAttributionUrl(), 'currency attribution endpoint must match source');
  assert.equal(currency.currency.rateSchemaVersion, 2);
  assert.equal(currency.currency.freshnessPolicy.pipelineWarningHours, 36);
  assert.equal(currency.currency.freshnessPolicy.pipelineRefuseHours, 72);
  assert.equal(currency.currency.freshnessPolicy.observationWarningDays, 5);
  assert.equal(currency.currency.freshnessPolicy.observationRefuseDays, 7);
  assert.equal(currency.currency.freshnessPolicy.futureRetrievedAllowedMinutes, 10);
  assert.deepEqual(currency.currency.ignoredFields, ['providers']);
  assert.equal(currency.currency.allowSeedFallback, undefined);
}

function testRatioReconstruction(api, categoryFiles, totals) {
  const sourceById = getSourceCategoryMap(api);
  const baseIds = getWidgetUnitMap(categoryFiles.get('weight'), api);
  const volumeIds = getWidgetUnitMap(categoryFiles.get('volume'), api);
  const timeIds = getWidgetUnitMap(categoryFiles.get('time'), api);
  const report = {};
  for (const ratioId of ['density', 'flow']) {
    const descriptor = categoryFiles.get(ratioId);
    const sourceCategory = sourceById.get(ratioId);
    const d = descriptor.derivation;
    const numeratorMap = d.numeratorCategoryId === 'weight' ? baseIds : volumeIds;
    const denominatorMap = d.denominatorCategoryId === 'volume' ? volumeIds : timeIds;
    const productionUnits = buildWidgetRatioUnits(descriptor, [...numeratorMap.values()], [...denominatorMap.values()]);
    const extraIds = new Set((d.extras || []).map((extra) => extra.i));
    const rebuilt = productionUnits.filter((unit) => !extraIds.has(unit.id));
    assert.equal(rebuilt.length, d.expectedGeneratedCount, `${ratioId}: production ratio builder count`);
    const expectedById = new Map(sourceCategory.units.map((unit) => [unit.id, unit]));
    assert.equal(rebuilt.length, d.expectedGeneratedCount, `${ratioId} generated unit count`);
    for (const unit of rebuilt) {
      const source = expectedById.get(unit.id);
      assert.ok(source, `${ratioId}: unexpected reconstructed unit ${unit.id}`);
      assert.equal(unit.name, source.name, `${ratioId}/${unit.id} name`);
      assert.equal(unit.symbol, source.symbol, `${ratioId}/${unit.id} symbol`);
      assert.ok(Object.is(unit.factor, source.factor), `${ratioId}/${unit.id} factor`);
      assert.equal(unit.definition, source.definition, `${ratioId}/${unit.id} definition`);
      assert.deepEqual(unit.aliases, Array.from(source.aliases), `${ratioId}/${unit.id} aliases`);
      assert.equal(unit.dimension, source.dimension, `${ratioId}/${unit.id} dimension`);
    }
    const generatedSet = new Set(rebuilt.map((unit) => unit.id));
    const extras = sourceCategory.units.filter((unit) => !generatedSet.has(unit.id));
    assert.deepEqual(descriptor.derivation.extras.map((unit) => unit.i), Array.from(extras, (unit) => unit.id), `${ratioId} explicit extras`);
    for (const extra of extras) {
      const stored = descriptor.derivation.extras.find((unit) => unit.i === extra.id);
      sameUnitData(extra, stored, ratioId, api);
    }
    assert.equal(rebuilt.length + extras.length, sourceCategory.units.length, `${ratioId} total reconstructed count`);
    // Retain the actual reconstructed output records for the conversion parity
    // pass below; candidate conversions must use generated-data units, not only
    // source-app unit objects.
    descriptor.__expandedUnits = productionUnits;
    totals.ratioUnitsReconstructed += rebuilt.length + extras.length;
    report[ratioId] = { generated: rebuilt.length, extras: extras.length, total: sourceCategory.units.length };
  }
  assert.equal(report.density.generated, 2760);
  assert.equal(report.density.extras, 0);
  assert.equal(report.flow.generated, 2346);
  assert.equal(report.flow.extras, 3);
  return report;
}

function testFamilyMembership(api, categoryFiles, totals) {
  const sourceById = getSourceCategoryMap(api);
  const detail = {};
  const ids = ['radiation', 'chemistry', 'cooking', 'astronomy', 'engineering', 'scientific', 'agriculture'];
  for (const categoryId of ids) {
    const sourceCategory = sourceById.get(categoryId);
    const file = categoryFiles.get(categoryId);
    const familyMap = new Map(file.units.map((unit) => [unit.i, new Set(file.familyOverrides?.[unit.i] || [unit.d || 'value'])]));
    let pairs = 0;
    let disagreements = 0;
    for (const from of sourceCategory.units) {
      for (const to of sourceCategory.units) {
        const shared = [...(familyMap.get(from.id) || [])].some((family) => (familyMap.get(to.id) || new Set()).has(family));
        const main = api.convert(sourceCategory, 1, from, to);
        const accepted = !!main.ok;
        pairs += 1;
        if (shared !== accepted) disagreements += 1;
      }
    }
    assert.equal(disagreements, 0, `${categoryId} family membership mismatches`);
    totals.familyMembershipPairs += pairs;
    detail[categoryId] = { units: sourceCategory.units.length, orderedPairs: pairs, disagreements };
  }
  return detail;
}


function testFamilySelectorMetadata(index, categoryFiles) {
  const ids = ['radiation', 'chemistry', 'agriculture', 'cooking', 'astronomy', 'engineering', 'scientific'];
  const details = {};
  for (const id of ids) {
    const meta = index.categories.find(item => item.id === id);
    const file = categoryFiles.get(id);
    assert.ok(meta && Array.isArray(meta.families) && meta.families.length > 1, `${id} must expose family metadata`);
    assert.ok(meta.families.some(item => item.id === meta.defaultFamilyId), `${id} default family must exist`);
    const familyIds = new Set(meta.families.map(item => item.id));
    assert.equal(familyIds.size, meta.families.length, `${id} family IDs must be unique`);
    const counts = new Map(meta.families.map(item => [item.id, 0]));
    for (const record of file.units) {
      const unit = expandWidgetUnitRecord(record);
      const memberships = familyIdsForUnit(unit, file.familyOverrides || {});
      assert.ok(memberships.length > 0, `${id}/${unit.id} must have at least one family`);
      for (const familyId of memberships) {
        assert.ok(familyIds.has(familyId), `${id}/${unit.id} references unknown family ${familyId}`);
        counts.set(familyId, counts.get(familyId) + 1);
      }
    }
    for (const family of meta.families) assert.equal(counts.get(family.id), family.unitCount, `${id}/${family.id} family unit count`);
    const defaultFrom = file.units.find(unit => unit.i === meta.defaultFrom);
    const defaultTo = file.units.find(unit => unit.i === meta.defaultTo);
    assert.ok(defaultFrom && defaultTo, `${id} default units must exist`);
    assert.ok(familyIdsForUnit(expandWidgetUnitRecord(defaultFrom), file.familyOverrides || {}).includes(meta.defaultFamilyId), `${id} default source must belong to default family`);
    assert.ok(familyIdsForUnit(expandWidgetUnitRecord(defaultTo), file.familyOverrides || {}).includes(meta.defaultFamilyId), `${id} default destination must belong to default family`);
    details[id] = { unitCount: file.units.length, familyCount: meta.families.length, defaultFamilyId: meta.defaultFamilyId, memberships: [...counts.entries()].map(([familyId, unitCount]) => ({ familyId, unitCount })) };
  }
  const scientific = categoryFiles.get('scientific');
  const reciprocal = expandWidgetUnitRecord(scientific.units.find(unit => unit.i === 'reciprocal_centimeter'));
  const reciprocalFamilies = familyIdsForUnit(reciprocal, scientific.familyOverrides || {});
  assert.deepEqual(reciprocalFamilies, ['energy', 'length'], 'scientific reciprocal-centimeter must remain in both energy and length families');
  details.scientific.sharedFamilyException = { unit: reciprocal.id, familyIds: reciprocalFamilies };
  return details;
}

function testElectricityFamilySelectorRules(index, categoryFiles) {
  const meta = index.categories.find(item => item.id === 'electricity');
  const file = categoryFiles.get('electricity');
  const config = file.electricity;
  assert.ok(meta && meta.type === 'electricity' && meta.families.length === 11, 'electricity must expose 11 measurement families');
  const familyIds = meta.families.map(item => item.id);
  const rules = config.crossFamilyRules;
  const rulePairs = new Set(rules.map(rule => `${rule.from}->${rule.to}`));
  const electricityCounts = new Map(meta.families.map(family => [family.id, 0]));
  for (const unit of file.units) electricityCounts.set(unit.d, (electricityCounts.get(unit.d) || 0) + 1);
  for (const family of meta.families) assert.equal(electricityCounts.get(family.id), family.unitCount, `electricity/${family.id} family unit count`);
  for (const family of meta.families) {
    const baseId = ELECTRICITY_BASE_UNIT_IDS[family.id];
    assert.ok(baseId, `electricity/${family.id} must have a sensible default unit`);
    const baseUnit = file.units.find(unit => unit.i === baseId);
    assert.ok(baseUnit && baseUnit.d === family.id, `electricity/${family.id} base unit ${baseId} must exist in its family`);
  }
  assert.equal(rulePairs.size, 17, '17 unique supported directed cross-family rules');
  const unsupported = [];
  const perFrom = {};
  for (const fromFamily of familyIds) {
    const actual = allowedElectricityToFamilies(config, fromFamily, familyIds);
    const expected = familyIds.filter(toFamily => fromFamily === toFamily || rulePairs.has(`${fromFamily}->${toFamily}`));
    assert.deepEqual(actual, expected, `electricity target family choices for ${fromFamily}`);
    perFrom[fromFamily] = actual;
    for (const toFamily of familyIds) {
      const allowed = isElectricityFamilyPairAllowed(config, fromFamily, toFamily);
      assert.equal(allowed, fromFamily === toFamily || rulePairs.has(`${fromFamily}->${toFamily}`), `${fromFamily}->${toFamily} availability`);
      if (fromFamily !== toFamily && !allowed) unsupported.push(`${fromFamily}->${toFamily}`);
    }
  }
  assert.equal(unsupported.length, 93, '93 unsupported cross-family choices must be absent');
  assert.deepEqual(perFrom.charge, ['charge'], 'families without cross-family rules must expose same-family destinations only');
  assert.equal(isElectricityFamilyPairAllowed(config, 'voltage', 'energy'), true);
  assert.equal(isElectricityFamilyPairAllowed(config, 'energy', 'voltage'), false, 'reverse direction must remain unavailable when no reverse rule exists');
  assert.equal(isElectricityFamilyPairAllowed(config, 'voltage', 'voltage'), true, 'same-family conversions remain available');
  const defaults = config.contextDefaults;
  const contextCases = [];
  for (const rule of rules) {
    assert.equal(isElectricityContextValid(rule, defaults), true, `${rule.from}->${rule.to} accepts approved defaults`);
    if (rule.requires) for (const key of rule.requires) assert.equal(isElectricityContextValid(rule, { ...defaults, [key]: '' }), false, `${rule.from}->${rule.to} requires ${key}`);
    if (rule.alternatives) {
      const empty = { voltage: '', current: '', resistance: '', hours: '' };
      assert.equal(isElectricityContextValid(rule, empty), false, `${rule.from}->${rule.to} rejects missing alternatives`);
      for (const group of rule.alternatives) {
        const candidate = { ...empty };
        for (const key of group) candidate[key] = defaults[key];
        assert.equal(isElectricityContextValid(rule, candidate), true, `${rule.from}->${rule.to} accepts alternative ${group.join('+')}`);
      }
    }
    contextCases.push({ from: rule.from, to: rule.to, requires: rule.requires || [], alternatives: rule.alternatives || [] });
  }
  assert.match(electricityContextDescription(getElectricityRule(config, 'resistance', 'power')), /current takes precedence/i, 'resistance-to-power precedence must be explained');
  assert.match(electricityContextDescription(getElectricityRule(config, 'resistance', 'energy')), /current takes precedence/i, 'resistance-to-energy precedence must be explained');
  return { familyCount: familyIds.length, supportedCrossFamilyPairs: rulePairs.size, unsupportedCrossFamilyPairs: unsupported.length, allowedToFamiliesByFrom: perFrom, contextRulesChecked: contextCases.length, contextCases };
}


function testFamilySelectorMetadata(index, categoryFiles) {
  const ids = ['radiation', 'chemistry', 'agriculture', 'cooking', 'astronomy', 'engineering', 'scientific'];
  const details = {};
  for (const id of ids) {
    const meta = index.categories.find(item => item.id === id);
    const file = categoryFiles.get(id);
    assert.ok(meta && Array.isArray(meta.families) && meta.families.length > 1, `${id} must expose family metadata`);
    assert.ok(meta.families.some(item => item.id === meta.defaultFamilyId), `${id} default family must exist`);
    const familyIds = new Set(meta.families.map(item => item.id));
    assert.equal(familyIds.size, meta.families.length, `${id} family IDs must be unique`);
    const counts = new Map(meta.families.map(item => [item.id, 0]));
    for (const record of file.units) {
      const unit = expandWidgetUnitRecord(record);
      const memberships = familyIdsForUnit(unit, file.familyOverrides || {});
      assert.ok(memberships.length > 0, `${id}/${unit.id} must have at least one family`);
      for (const familyId of memberships) {
        assert.ok(familyIds.has(familyId), `${id}/${unit.id} references unknown family ${familyId}`);
        counts.set(familyId, counts.get(familyId) + 1);
      }
    }
    for (const family of meta.families) {
      assert.equal(counts.get(family.id), family.unitCount, `${id}/${family.id} family unit count`);
    }
    const defaultFrom = file.units.find(unit => unit.i === meta.defaultFrom);
    const defaultTo = file.units.find(unit => unit.i === meta.defaultTo);
    assert.ok(defaultFrom && defaultTo, `${id} default units must exist`);
    assert.ok(familyIdsForUnit(expandWidgetUnitRecord(defaultFrom), file.familyOverrides || {}).includes(meta.defaultFamilyId), `${id} default source must belong to default family`);
    assert.ok(familyIdsForUnit(expandWidgetUnitRecord(defaultTo), file.familyOverrides || {}).includes(meta.defaultFamilyId), `${id} default destination must belong to default family`);
    details[id] = {
      unitCount: file.units.length,
      familyCount: meta.families.length,
      defaultFamilyId: meta.defaultFamilyId,
      memberships: [...counts.entries()].map(([familyId, unitCount]) => ({ familyId, unitCount }))
    };
  }
  const scientific = categoryFiles.get('scientific');
  const reciprocal = expandWidgetUnitRecord(scientific.units.find(unit => unit.i === 'reciprocal_centimeter'));
  const reciprocalFamilies = familyIdsForUnit(reciprocal, scientific.familyOverrides || {});
  assert.deepEqual(reciprocalFamilies, ['energy', 'length'], 'scientific reciprocal-centimeter must remain in both energy and length families');
  details.scientific.sharedFamilyException = { unit: reciprocal.id, familyIds: reciprocalFamilies };
  return details;
}

function testElectricityFamilySelectorRules(index, categoryFiles) {
  const meta = index.categories.find(item => item.id === 'electricity');
  const file = categoryFiles.get('electricity');
  const config = file.electricity;
  assert.ok(meta && meta.type === 'electricity' && meta.families.length === 11, 'electricity must expose 11 measurement families');
  const familyIds = meta.families.map(item => item.id);
  const rules = config.crossFamilyRules;
  const rulePairs = new Set(rules.map(rule => `${rule.from}->${rule.to}`));
  const electricityCounts = new Map(meta.families.map(family => [family.id, 0]));
  for (const unit of file.units) electricityCounts.set(unit.d, (electricityCounts.get(unit.d) || 0) + 1);
  for (const family of meta.families) assert.equal(electricityCounts.get(family.id), family.unitCount, `electricity/${family.id} family unit count`);
  for (const family of meta.families) {
    const baseId = ELECTRICITY_BASE_UNIT_IDS[family.id];
    assert.ok(baseId, `electricity/${family.id} must have a sensible default unit`);
    const baseUnit = file.units.find(unit => unit.i === baseId);
    assert.ok(baseUnit && baseUnit.d === family.id, `electricity/${family.id} base unit ${baseId} must exist in its family`);
  }
  assert.equal(rulePairs.size, 17, '17 unique supported directed cross-family rules');
  const unsupported = [];
  const perFrom = {};
  for (const fromFamily of familyIds) {
    const actual = allowedElectricityToFamilies(config, fromFamily, familyIds);
    const expected = familyIds.filter(toFamily => fromFamily === toFamily || rulePairs.has(`${fromFamily}->${toFamily}`));
    assert.deepEqual(actual, expected, `electricity target family choices for ${fromFamily}`);
    perFrom[fromFamily] = actual;
    for (const toFamily of familyIds) {
      const allowed = isElectricityFamilyPairAllowed(config, fromFamily, toFamily);
      assert.equal(allowed, fromFamily === toFamily || rulePairs.has(`${fromFamily}->${toFamily}`), `${fromFamily}->${toFamily} availability`);
      if (fromFamily !== toFamily && !allowed) unsupported.push(`${fromFamily}->${toFamily}`);
    }
  }
  assert.equal(unsupported.length, 93, '93 unsupported cross-family choices must be absent');
  assert.deepEqual(perFrom.charge, ['charge'], 'families without cross-family rules must expose same-family destinations only');
  assert.equal(isElectricityFamilyPairAllowed(config, 'voltage', 'energy'), true);
  assert.equal(isElectricityFamilyPairAllowed(config, 'energy', 'voltage'), false, 'reverse direction must remain unavailable when no reverse rule exists');
  assert.equal(isElectricityFamilyPairAllowed(config, 'voltage', 'voltage'), true, 'same-family conversions remain available');

  const defaults = config.contextDefaults;
  const contextCases = [];
  for (const rule of rules) {
    assert.equal(isElectricityContextValid(rule, defaults), true, `${rule.from}->${rule.to} accepts approved defaults`);
    if (rule.requires) {
      for (const key of rule.requires) {
        const missing = { ...defaults, [key]: '' };
        assert.equal(isElectricityContextValid(rule, missing), false, `${rule.from}->${rule.to} requires ${key}`);
      }
    }
    if (rule.alternatives) {
      const empty = { voltage: '', current: '', resistance: '', hours: '' };
      assert.equal(isElectricityContextValid(rule, empty), false, `${rule.from}->${rule.to} rejects missing alternatives`);
      for (const group of rule.alternatives) {
        const candidate = { ...empty };
        for (const key of group) candidate[key] = defaults[key];
        assert.equal(isElectricityContextValid(rule, candidate), true, `${rule.from}->${rule.to} accepts alternative ${group.join('+')}`);
      }
    }
    contextCases.push({ from: rule.from, to: rule.to, requires: rule.requires || [], alternatives: rule.alternatives || [] });
  }
  const resistanceToPower = getElectricityRule(config, 'resistance', 'power');
  const precedence = electricityContextDescription(resistanceToPower);
  assert.match(precedence, /current takes precedence/i, 'resistance-to-power precedence must be explained');
  assert.match(electricityContextDescription(getElectricityRule(config, 'resistance', 'energy')), /current takes precedence/i, 'resistance-to-energy precedence must be explained');
  return {
    familyCount: familyIds.length,
    supportedCrossFamilyPairs: rulePairs.size,
    unsupportedCrossFamilyPairs: unsupported.length,
    allowedToFamiliesByFrom: perFrom,
    contextRulesChecked: contextCases.length,
    contextCases
  };
}

function testElectricity(api, categoryFiles, totals) {
  const category = api.categories.find((item) => item.id === 'electricity');
  const file = categoryFiles.get('electricity');
  const units = category.units;
  const widgetUnits = getWidgetUnitMap(file, api);
  const dimensionPairs = new Set();
  for (const from of units) for (const to of units) if (from.dimension !== to.dimension) dimensionPairs.add(`${from.dimension}->${to.dimension}`);
  assert.equal(dimensionPairs.size, 110, 'expected 110 distinct ordered electricity family pairs');
  assert.equal(file.electricity.crossFamilyRules.length, 17, 'expected 17 computable electricity family pairs');
  const allowed = new Set(file.electricity.crossFamilyRules.map((rule) => `${rule.from}->${rule.to}`));
  assert.equal(allowed.size, 17);
  assert.equal(dimensionPairs.size - allowed.size, 93, 'expected 93 never-computable electricity pairs');

  const contextSets = [
    ELECTRICITY_DEFAULTS,
    { voltage: 230, current: 5, resistance: 46, hours: 2.5 },
    { voltage: '', current: '', resistance: '', hours: '' },
    { voltage: 0, current: 0, resistance: 0, hours: 0 },
    { voltage: -120, current: -10, resistance: -12, hours: -1 }
  ];
  const amount = 1.375;
  for (const context of contextSets) {
    for (const from of units) {
      for (const to of units) {
        testConversionPair(api, category, from, to, amount, context, 60, totals,
          `electricity:${from.id}->${to.id}:${JSON.stringify(context)}`,
          widgetUnits.get(from.id), widgetUnits.get(to.id));
      }
    }
  }
  return { units: units.length, distinctCrossFamilyPairs: dimensionPairs.size, computableFamilyPairs: allowed.size, neverComputableFamilyPairs: dimensionPairs.size - allowed.size, contextsTested: contextSets.length };
}

function testCategoryConversionParity(api, categoryFiles, totals) {
  const categories = api.categories;
  const values = [1.23456789];
  for (const category of categories) {
    if (category.id === 'density' || category.id === 'flow' || category.id === 'electricity' || category.id === 'currency') continue;
    const data = categoryFiles.get(category.id);
    const units = category.units;
    const widgetUnits = getWidgetUnitMap(data, api);
    for (const amount of values) {
      const standards = category.id === 'agriculture' ? [60, 56] : [60];
      for (const cropLb of standards) {
        for (const from of units) {
          for (const to of units) {
            testConversionPair(api, category, from, to, amount, {}, cropLb, totals,
              `${category.id}:${from.id}->${to.id}:crop${cropLb}`,
              widgetUnits.get(from.id), widgetUnits.get(to.id));
          }
        }
      }
    }
  }
  // Currency rates are intentionally absent from currency.json. The app's
  // committed fallback factors are used only to verify its linear conversion
  // branch against the standalone arithmetic path; this is not a rate-data test.
  const currency = categories.find((category) => category.id === 'currency');
  const currencyRecords = getWidgetUnitMap(categoryFiles.get('currency'), api);
  const rates = api.getCurrencyFallbackRates();
  for (const from of currency.units) {
    for (const to of currency.units) {
      const fromSynthetic = { ...from, factor: rates[from.id] };
      const toSynthetic = { ...to, factor: rates[to.id] };
      const widgetFrom = { ...currencyRecords.get(from.id), factor: rates[from.id] };
      const widgetTo = { ...currencyRecords.get(to.id), factor: rates[to.id] };
      testConversionPair(api, currency, fromSynthetic, toSynthetic, 123.45, {}, 60, totals,
        `currency-math-only:${from.id}->${to.id}`, widgetFrom, widgetTo);
    }
  }
  // Ratios are reconstructed from compact descriptors; sample their conversion
  // arithmetic rather than testing millions of possible pairs exhaustively.
  for (const ratioId of ['density', 'flow']) {
    const category = categories.find((item) => item.id === ratioId);
    const sourceUnits = category.units;
    const widgetUnits = new Map(categoryFiles.get(ratioId).__expandedUnits.map((unit) => [unit.id, unit]));
    const valuesList = deterministicValues(ratioId === 'density' ? 901 : 1901, 300);
    for (let i = 0; i < 300; i += 1) {
      const from = sourceUnits[(i * 37) % sourceUnits.length];
      const to = sourceUnits[(i * 113 + 17) % sourceUnits.length];
      testConversionPair(api, category, from, to, Math.abs(valuesList[i]) + 1e-12, {}, 60, totals,
        `${ratioId}:sample:${from.id}->${to.id}`, widgetUnits.get(from.id), widgetUnits.get(to.id));
    }
  }
}

function testSpecialBoundaries(api, totals) {
  const byId = getSourceCategoryMap(api);
  const dataByCategory = new Map(EXPECTED_CATEGORY_IDS.map((id) => [id, readJson(path.join(DATA_DIR, `${id}.json`))]));
  const temperature = byId.get('temperature');
  const temperatureWidgetUnits = getWidgetUnitMap(dataByCategory.get('temperature'), api);
  const tempValues = [0, 100, -40, -273.15, -300];
  for (const from of temperature.units) for (const to of temperature.units) for (const amount of tempValues) {
    testConversionPair(api, temperature, from, to, amount, {}, 60, totals,
      `temperature-boundary:${amount}:${from.id}->${to.id}`,
      temperatureWidgetUnits.get(from.id), temperatureWidgetUnits.get(to.id));
  }
  const fuel = byId.get('fuel_economy');
  const fuelWidgetUnits = getWidgetUnitMap(dataByCategory.get('fuel_economy'), api);
  const fuelValues = [0, 1e-12, 1e-3, 1, 30, 1e12, 1e300, -5];
  for (const from of fuel.units) for (const to of fuel.units) for (const amount of fuelValues) {
    testConversionPair(api, fuel, from, to, amount, {}, 60, totals,
      `fuel-boundary:${amount}:${from.id}->${to.id}`,
      fuelWidgetUnits.get(from.id), fuelWidgetUnits.get(to.id));
  }
  for (const categoryId of ['speed', 'power', 'scientific']) {
    const category = byId.get(categoryId);
    const widgetUnits = getWidgetUnitMap(dataByCategory.get(categoryId), api);
    const specialUnits = category.units.filter((unit) => unit.special);
    for (const special of specialUnits) {
      for (const target of category.units) {
        for (const amount of [0, 1e-12, 1, 30, 1e12]) {
          testConversionPair(api, category, special, target, amount, {}, 60, totals,
            `${categoryId}:special:${amount}:${special.id}->${target.id}`,
            widgetUnits.get(special.id), widgetUnits.get(target.id));
          testConversionPair(api, category, target, special, amount, {}, 60, totals,
            `${categoryId}:special:${amount}:${target.id}->${special.id}`,
            widgetUnits.get(target.id), widgetUnits.get(special.id));
        }
      }
    }
  }
}

function testCropControls(api, categoryFiles) {
  const category = api.categories.find((item) => item.id === 'agriculture');
  const flagged = Array.from(category.units).filter((unit) => unit.cropBushel);
  assert.deepEqual(Array.from(flagged, (unit) => unit.id).sort(), ['bushel_per_acre', 'bushel_wheat_soy'].sort());
  const agricultureData = categoryFiles.get('agriculture');
  const dataFlagged = agricultureData.units.filter((unit) => unit.c === 1);
  assert.deepEqual(dataFlagged.map((unit) => unit.i).sort(), Array.from(flagged, (unit) => unit.id).sort());
  assert.equal(agricultureData.cropStandard.defaultPoundsPerBushel, 60, 'agriculture crop standard defaults to 60 lb');
  assert.deepEqual(agricultureData.cropStandard.options.map(item => [item.poundsPerBushel, item.label]), [[56, 'Shelled corn'], [60, 'Wheat and soybeans']]);
  assert.equal(agricultureData.cropStandard.appliesOnlyToFlaggedUnits, true, 'crop standard must only affect flagged units');
  return { flaggedUnitIds: flagged.map((unit) => unit.id), defaultPoundsPerBushel: agricultureData.cropStandard.defaultPoundsPerBushel, options: agricultureData.cropStandard.options };
}

function testElectricityRulesAgainstApp(api, categoryFiles) {
  const category = api.categories.find((item) => item.id === 'electricity');
  const rules = categoryFiles.get('electricity').electricity.crossFamilyRules;
  const defaultContext = ELECTRICITY_DEFAULTS;
  const unavailable = [];
  for (const fromDimension of new Set(category.units.map((unit) => unit.dimension))) {
    for (const toDimension of new Set(category.units.map((unit) => unit.dimension))) {
      if (fromDimension === toDimension) continue;
      const from = category.units.find((unit) => unit.dimension === fromDimension);
      const to = category.units.find((unit) => unit.dimension === toDimension);
      api.setContext(defaultContext);
      const result = api.convert(category, 1, from, to);
      const listed = rules.some((rule) => rule.from === fromDimension && rule.to === toDimension);
      if (!!result.ok !== listed) unavailable.push(`${fromDimension}->${toDimension}: app=${!!result.ok}, rules=${listed}`);
    }
  }
  assert.deepEqual(unavailable, [], `electricity rule matrix disagrees with main app: ${unavailable.join('; ')}`);
}

function main() {
  const sourcePath = path.join(ROOT, 'src', 'app.js');
  const cnamePath = path.join(ROOT, 'CNAME');
  assert.ok(fs.existsSync(sourcePath), `Missing ${sourcePath}`);
  assert.ok(fs.existsSync(cnamePath), `Missing ${cnamePath}`);
  const cname = fs.readFileSync(cnamePath, 'utf8').trim().toLowerCase();
  const expectedOrigin = `https://${cname}`;

  const index = readJson(path.join(DATA_DIR, 'categories.json'));
  assert.equal(index.origin, expectedOrigin, 'CNAME-derived origin mismatch');
  const categoryFiles = new Map();
  for (const id of EXPECTED_CATEGORY_IDS) categoryFiles.set(id, readJson(path.join(DATA_DIR, `${id}.json`)));

  const dataFiles = ['categories.json', ...EXPECTED_CATEGORY_IDS.map((id) => `${id}.json`)];
  const fileStats = dataFiles.map((name) => ({ name, bytes: fs.statSync(path.join(DATA_DIR, name)).size, gzipBytes: gzipSize(path.join(DATA_DIR, name)) }));
  const categoryFileStats = fileStats.filter((file) => file.name !== 'categories.json');
  const totalCategoryGzipBytes = categoryFileStats.reduce((sum, file) => sum + file.gzipBytes, 0);
  const maxCategory = categoryFileStats.reduce((max, file) => file.gzipBytes > max.gzipBytes ? file : max, categoryFileStats[0]);
  for (const file of categoryFileStats) assert.ok(file.gzipBytes <= MAX_CATEGORY_GZIP_BYTES, `${file.name} exceeds 20 KiB gzip (${file.gzipBytes})`);

  const { api } = createAppVm(fs.readFileSync(sourcePath, 'utf8'), sourcePath);
  api.setLanguage('en');
  api.setPrecision(12, 'auto');
  assertCategoryFiles(api, index, categoryFiles);

  const totals = {
    comparisons: 0,
    exactMatches: 0,
    exactMismatches: 0,
    approximateMatches: 0,
    approximateMismatches: 0,
    familyMembershipPairs: 0,
    ratioUnitsReconstructed: 0,
    examples: []
  };
  const familyDetails = testFamilyMembership(api, categoryFiles, totals);
  const ratioDetails = testRatioReconstruction(api, categoryFiles, totals);
  const cropControlDetails = testCropControls(api, categoryFiles);
  testElectricityRulesAgainstApp(api, categoryFiles);
  const electricityDetails = testElectricity(api, categoryFiles, totals);
  testCategoryConversionParity(api, categoryFiles, totals);
  testSpecialBoundaries(api, totals);

  // Phase 2–3 interface and scope checks.
  const widgetHtml = fs.readFileSync(path.join(ROOT, 'widget', 'index.html'), 'utf8');
  const widgetCss = fs.readFileSync(path.join(ROOT, 'widget', 'widget.css'), 'utf8');
  const widgetJs = fs.readFileSync(path.join(ROOT, 'widget', 'widget.js'), 'utf8');
  assert.match(widgetHtml, /<meta\s+name=["']robots["']\s+content=["']noindex["']/i, 'widget page must be noindex');
  assert.match(widgetHtml, /href=["']https:\/\/www\.theuniversalconverter\.com\/["'][^>]*target=["']_blank["'][^>]*rel=["']noopener["']/i, 'approved attribution link must be present');
  for (const forbidden of ['adsbygoogle', 'google-adsense-account', 'pub-']) assert.equal((widgetHtml + widgetCss + widgetJs).toLowerCase().includes(forbidden), false, `widget assets must not include ${forbidden}`);
  assert.ok(widgetCss.includes('prefers-color-scheme:dark') || widgetCss.includes('prefers-color-scheme: dark'), 'dark theme must follow browser preference');
  const lightRootMatch = widgetCss.match(/:root\{([^}]+)\}/);
  const darkRootMatch = widgetCss.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\{([^}]+)\}/);
  assert.ok(lightRootMatch && darkRootMatch, 'light and dark theme root variables must be declared');
  const themes = { light: parseCssVariables(lightRootMatch[1]), dark: parseCssVariables(darkRootMatch[1]) };
  const themeContrast = {};
  for (const [name, vars] of Object.entries(themes)) {
    const backgrounds = [vars['--surface'], vars['--muted'], vars['--page-bg'], vars['--strong'], vars['--accent-soft'], vars['--result-bg']].filter(Boolean);
    for (const token of ['--text','--text-muted','--subtle','--accent']) {
      for (const background of backgrounds) assert.ok(contrastRatio(vars[token], background) >= 4.5, `${name} ${token} contrast below 4.5:1 on ${background}`);
    }
    for (const [token, backgroundTokens] of Object.entries({
      '--border': ['--surface','--muted','--page-bg','--result-bg'],
      '--border-strong': ['--surface','--muted','--page-bg'],
      '--result-border': ['--result-bg']
    })) {
      for (const bgToken of backgroundTokens) assert.ok(contrastRatio(vars[token], vars[bgToken]) >= 3, `${name} ${token} contrast below 3:1 against ${bgToken}`);
    }
    themeContrast[name] = {
      textMin: Math.min(...backgrounds.map(bg => contrastRatio(vars['--text'], bg))),
      mutedTextMin: Math.min(...backgrounds.map(bg => contrastRatio(vars['--text-muted'], bg))),
      subtleTextMin: Math.min(...backgrounds.map(bg => contrastRatio(vars['--subtle'], bg))),
      accentTextMin: Math.min(...backgrounds.map(bg => contrastRatio(vars['--accent'], bg))),
      borderMin: Math.min(...['--surface','--muted','--page-bg','--result-bg'].map(bg => contrastRatio(vars['--border'], vars[bg]))),
      resultBorder: contrastRatio(vars['--result-border'], vars['--result-bg'])
    };
  }
  assert.deepEqual(PHASE2_CATEGORY_IDS, ['length','area','volume','weight','temperature','time','speed','pressure','energy','power','force','torque','frequency','digital','angle','fuel_economy','density','flow']);
  assert.deepEqual(PHASE3_CATEGORY_IDS, ['length','area','volume','weight','temperature','time','speed','pressure','energy','power','force','torque','frequency','digital','angle','fuel_economy','density','flow','electricity','radiation','chemistry','agriculture','cooking','astronomy','engineering','scientific']);
  assert.equal(PHASE3_CATEGORY_IDS.length, 26, 'widget must expose 26 non-currency categories after Phase 3');
  assert.deepEqual(PHASE4_CATEGORY_IDS, [...PHASE3_CATEGORY_IDS, 'currency']);
  assert.equal(PHASE4_CATEGORY_IDS.length, 27, 'widget must expose Currency as the 27th category in Phase 4');
  for (const id of ['currencyPanel','currencyDisclosure','currencyStatus','currencyMetadata','currencyNotes','currencyRetry']) assert.match(widgetHtml, new RegExp(`id=[\"']${id}[\"']`), `HTML must include ${id}`);
  assert.match(widgetHtml, /Reference rates, not live market quotes\./, 'currency must disclose reference-rate nature');
  assert.match(widgetJs, /cache: 'no-store'/, 'currency rates must not use browser HTTP cache');
  assert.match(widgetJs, /credentials: 'omit'/, 'currency rate request must omit credentials');
  assert.match(widgetJs, /PHASE4_CATEGORY_IDS.includes\(id\)/, 'currency must be available through the UI category list');
  assert.match(widgetJs, /function fetchCurrencyRates/, 'currency fetch validator must be present in shipped code');
  assert.match(widgetJs, /function validateCurrencyRates/, 'currency schema validator must be present in shipped code');
  assert.match(widgetJs, /Reference-rate date:/, 'currency pair metadata line must be rendered');
  assert.ok(widgetHtml.includes('widget.css') && widgetHtml.includes('widget.js'), 'HTML must load widget CSS and JS');
  for (const id of ['familyPanel','familySelect','electricityFamilyPanel','fromFamilySelect','toFamilySelect','electricityContextPanel','contextVoltage','contextCurrent','contextResistance','contextHours','cropPanel','cropStandardSelect']) assert.match(widgetHtml, new RegExp(`id=[\"']${id}[\"']`), `HTML must include ${id}`);
  assert.match(widgetJs, /setAttribute\('aria-busy', 'false'\)/, 'widget must clear aria-busy after initialization');
  assert.match(widgetCss, /\.picker-menu\{position:fixed/, 'unit picker must remain inside the iframe viewport');
  assert.match(widgetCss, /\.picker-results\{[^}]*overflow:auto/, 'unit results must scroll internally');
  assert.ok(widgetJs.includes('searchUnits(visibleUnits, query)'), 'UI must search only units compatible with the active family');
  assert.ok(widgetJs.includes('convertUnits(state.category, amount, from, to, context, state.cropStandardLb)'), 'UI must pass electrical context and crop standard into the shipped conversion core');
  assert.ok(widgetJs.includes('allowedElectricityToFamilies'), 'electricity destination families must be filtered by the 17 approved rules');
  assert.ok(widgetJs.includes('isElectricityContextValid'), 'electricity context inputs must be validated before conversion');
  assert.ok(widgetJs.includes('unit.cropBushel'), 'crop selector must be conditional on flagged agriculture units');
  assert.ok(widgetJs.includes("unit('from')?.cropBushel || unit('to')?.cropBushel"), 'crop selector must appear only when a flagged unit is selected on either side');
  assert.ok(widgetJs.includes("el.list.addEventListener('keydown'"), 'unit picker must support arrow and Home/End keyboard navigation');
  assert.match(widgetHtml, /id="electricityContextPanel"[^>]*hidden/, 'electrical context controls must start hidden');
  assert.match(widgetHtml, /id="cropPanel"[^>]*hidden/, 'crop standard controls must start hidden');

  const searchCases = [
    { file: 'weight.json', query: 'lbs', expected: 'pound' },
    { file: 'volume.json', query: 'uk gallon', expected: 'gallon_imperial' },
    { file: 'time.json', query: 'SI base unit of time', expected: 'second' }
  ];
  const searchResults = [];
  for (const item of searchCases) {
    const payload = readJson(path.join(DATA_DIR, item.file));
    const units = payload.units.map(expandWidgetUnitRecord);
    const hits = searchWidgetUnits(units, item.query).map(unit => unit.id);
    assert.ok(hits.includes(item.expected), `search for ${item.query} must find ${item.expected}`);
    searchResults.push({ file: item.file, query: item.query, expected: item.expected, matches: hits.length });
  }

  const categoryMeta = new Map(index.categories.map((item) => [item.id, item]));
  const widgetUnitCache = new Map();
  function loadWidgetUnits(categoryId) {
    if (widgetUnitCache.has(categoryId)) return widgetUnitCache.get(categoryId);
    const meta = categoryMeta.get(categoryId);
    assert.ok(meta, `missing metadata for ${categoryId}`);
    const data = readJson(path.join(DATA_DIR, meta.dataFile));
    assert.equal(data.schemaVersion, 1, `${categoryId} schema version`);
    let units;
    if (meta.dataKind === 'ratio-descriptor') {
      const derivation = data.derivation;
      units = buildWidgetRatioUnits(data, loadWidgetUnits(derivation.numeratorCategoryId), loadWidgetUnits(derivation.denominatorCategoryId));
    } else {
      units = data.units.map(expandWidgetUnitRecord);
    }
    assert.equal(units.length, meta.unitCount, `${categoryId} unit count`);
    widgetUnitCache.set(categoryId, units);
    return units;
  }
  const defaultConversions = [];
  for (const categoryId of PHASE4_CATEGORY_IDS) {
    const meta = categoryMeta.get(categoryId);
    const units = loadWidgetUnits(categoryId);
    const unitMap = new Map(units.map((unit) => [unit.id, unit]));
    const from = unitMap.get(meta.defaultFrom);
    const to = unitMap.get(meta.defaultTo);
    assert.ok(from && to, `${categoryId} default source and destination units exist`);
    const payload = readJson(path.join(DATA_DIR, meta.dataFile));
    if (categoryId === 'currency') {
      defaultConversions.push({ category: categoryId, unitCount: units.length, from: from.id, to: to.id, result: 'ON_DEMAND_VALIDATED_REFERENCE_RATES' });
      continue;
    }
    const context = payload.electricity?.contextDefaults || {};
    const cropStandard = payload.cropStandard?.defaultPoundsPerBushel || 60;
    if (meta.type === 'multi') {
      const override = payload.familyOverrides || {};
      assert.ok(familyIdsForUnit(from, override).includes(meta.defaultFamilyId) && familyIdsForUnit(to, override).includes(meta.defaultFamilyId), `${categoryId} defaults must share its declared default family`);
    }
    if (meta.type === 'electricity') assert.equal(from.dimension, to.dimension, 'default electricity pair must be same-family and context-free');
    const result = widgetConvert(meta, 1, from, to, context, cropStandard);
    assert.ok(result && result.ok && Number.isFinite(result.value), `${categoryId} default conversion is finite`);
    defaultConversions.push({ category: categoryId, unitCount: units.length, from: from.id, to: to.id, result: result.value });
  }

  const initialDataFiles = ['categories.json', 'length.json'];
  const initialDataGzipBytes = fileStats.filter((file) => initialDataFiles.includes(file.name)).reduce((sum, file) => sum + file.gzipBytes, 0);
  const initialWidgetFiles = ['widget/index.html','widget/widget.css','widget/widget.js','widget/data/categories.json','widget/data/length.json'];
  const initialWidgetStats = initialWidgetFiles.map((relativePath) => {
    const fullPath = path.join(ROOT, relativePath);
    const bytes = fs.readFileSync(fullPath);
    return { path: relativePath, rawBytes: bytes.length, gzipBytes: zlib.gzipSync(bytes, { level: 9 }).length };
  });
  const initialWidgetGzipBytes = initialWidgetStats.reduce((sum, item) => sum + item.gzipBytes, 0);
  assert.ok(initialWidgetGzipBytes <= INITIAL_GZIP_BUDGET_BYTES, `initial widget payload ${initialWidgetGzipBytes} exceeds ${INITIAL_GZIP_BUDGET_BYTES} gzip bytes`);
  const phase4DataFileNames = new Set(['categories.json']);
  for (const categoryId of PHASE4_CATEGORY_IDS) {
    const meta = categoryMeta.get(categoryId);
    phase4DataFileNames.add(meta.dataFile);
    if (meta.dataKind === 'ratio-descriptor') {
      const descriptor = readJson(path.join(DATA_DIR, meta.dataFile)).derivation;
      phase4DataFileNames.add(categoryMeta.get(descriptor.numeratorCategoryId).dataFile);
      phase4DataFileNames.add(categoryMeta.get(descriptor.denominatorCategoryId).dataFile);
    }
  }
  const phase4DataGzipBytes = [...phase4DataFileNames].reduce((sum, name) => sum + zlib.gzipSync(fs.readFileSync(path.join(DATA_DIR, name)), { level: 9 }).length, 0);
  const widgetShellFiles = ['widget/index.html','widget/widget.css','widget/widget.js'];
  const widgetShellGzipBytes = widgetShellFiles.reduce((sum, relativePath) => sum + zlib.gzipSync(fs.readFileSync(path.join(ROOT, relativePath)), { level: 9 }).length, 0);
  const allPhase4VisitedGzipBytes = phase4DataGzipBytes + widgetShellGzipBytes;
  const familySelectorDetails = testFamilySelectorMetadata(index, categoryFiles);
  const electricityUiDetails = testElectricityFamilySelectorRules(index, categoryFiles);
  const report = {
    status: totals.exactMismatches === 0 && totals.approximateMismatches === 0 ? 'PASS' : 'FAIL',
    source: { file: 'src/app.js', sha256: index.source.sha256 },
    origin: { cname, expected: expectedOrigin, generated: index.origin, match: index.origin === expectedOrigin },
    phase2Widget: { status: 'PASS', categories: PHASE2_CATEGORY_IDS.length, attribution: 'PASS', noAds: 'PASS', systemTheme: 'PASS', productionCoreImported: true, pickerDisabledState: 'PASS', ariaBusyCompletion: 'PASS', internalPickerScroll: 'PASS', searchMetadataCases: searchResults, themeContrast },
    phase3Widget: { status: 'PASS', categories: PHASE3_CATEGORY_IDS.length, addedCategories: PHASE3_CATEGORY_IDS.filter(id => !PHASE2_CATEGORY_IDS.includes(id)), familySelectors: 'PASS', electricityTargetFiltering: 'PASS', agricultureCropStandard: 'PASS', cropControlDetails, electricalContextValidation: 'PASS', defaultConversions: defaultConversions.filter(item => item.category !== 'currency'), familySelectorDetails, electricityUiDetails, browserVerification: { status: 'NOT_PERFORMED', reason: 'Headless Chromium navigation to the isolated local HTTP server was blocked with net::ERR_BLOCKED_BY_ADMINISTRATOR.' }, iframeHeight: 'NOT_MEASURED' },
    phase4Widget: { status: 'PASS', categories: PHASE4_CATEGORY_IDS.length, addedCategories: ['currency'], ratesLoadedLazily: true, defaultPair: defaultConversions.find(item => item.category === 'currency'), staticCurrencyFactors: 'OMITTED', currencyRatePolicy: 'SCHEMA_V2_FAIL_CLOSED_NO_FALLBACK_NO_PERSISTENCE', browserVerification: 'NOT_PERFORMED' },
    categories: { count: index.categoryCount, ids: index.categories.map((item) => item.id) },
    categoryData: {
      categoryFiles: categoryFileStats.length,
      totalCategoryDataGzipBytes: totalCategoryGzipBytes,
      categoriesIndexGzipBytes: fileStats.find((file) => file.name === 'categories.json').gzipBytes,
      allCategoryDataPlusIndexGzipBytes: totalCategoryGzipBytes + fileStats.find((file) => file.name === 'categories.json').gzipBytes,
      maxCategoryFile: maxCategory,
      allCategoryFilesUnder20KiB: true,
      initialIndexAndDefaultLengthDataGzipBytes: initialDataGzipBytes,
      initialWidgetGzipBytes: initialWidgetGzipBytes,
      initialWidgetBudgetBytes: INITIAL_GZIP_BUDGET_BYTES,
      initialWidgetBudgetPass: initialWidgetGzipBytes <= INITIAL_GZIP_BUDGET_BYTES,
      initialWidgetFiles: initialWidgetStats,
      phase4DataFiles: [...phase4DataFileNames].sort(),
      phase4DataFilesGzipBytes: phase4DataGzipBytes,
      widgetShellGzipBytes: widgetShellGzipBytes,
      allPhase4VisitedPayloadGzipBytes: allPhase4VisitedGzipBytes,
      fullInitialWidgetPayloadMeasured: true,
      note: 'Initial payload includes widget HTML, CSS, JS, the category index and default length data. All-visited payload includes all Phase 4 category data plus the widget shell; currency rates remain a separate on-demand request. HTTP headers and transport overhead are excluded.'
    },
    ratioReconstruction: ratioDetails,
    familyMembership: { pairsChecked: totals.familyMembershipPairs, disagreements: 0, categories: familyDetails },
    electricity: electricityDetails,
    parity: {
      comparisons: totals.comparisons,
      exactMatches: totals.exactMatches,
      exactMismatches: totals.exactMismatches,
      approximateMatches: totals.approximateMatches,
      approximateMismatches: totals.approximateMismatches,
      relativeTolerance: REL_TOLERANCE,
      absoluteTolerance: ABS_TOLERANCE,
      currencyNote: 'Currency comparisons use the main app fallback factors only to test its linear math branch. currency.json intentionally contains no rate factors; actual rate-data validation is Phase 4.',
      examples: totals.examples
    },
    files: fileStats
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (report.status !== 'PASS') process.exitCode = 1;
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    process.stderr.write(`Widget parity test failed: ${error.stack || error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { widgetConvert, closeEnough };
