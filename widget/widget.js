(function (global) {
'use strict';
const WIDGET_ASSET_VERSION = '5.1.0';
const PHASE2_CATEGORY_IDS = Object.freeze(['length','area','volume','weight','temperature','time','speed','pressure','energy','power','force','torque','frequency','digital','angle','fuel_economy','density','flow']);
const MAX_INITIAL_RATIO_RESULTS = 60;
const MAX_SEARCH_RESULTS = 100;
function genericAliases(id,name,symbol) {
  const values = new Set([id,name,symbol,String(id).replace(/_/g,' '),String(name).toLowerCase(),String(symbol).toLowerCase()]);
  const lower=String(name).toLowerCase(); if(!lower.endsWith('s')) values.add(`${lower}s`);
  return [...values].filter(Boolean);
}
function expandUnitRecord(r) {
  if(!r || typeof r.i!=='string' || typeof r.n!=='string' || typeof r.s!=='string') throw new Error('Invalid unit record.');
  const aliases=new Set(r.z===1?[]:genericAliases(r.i,r.n,r.s));
  for(const a of r.b||[]) aliases.add(a); for(const a of r.a||[]) aliases.add(a);
  const u={id:r.i,name:r.n,symbol:r.s,dimension:r.d||'value',definition:r.t||`${r.n} conversion unit.`,aliases:[...aliases]};
  if(Object.prototype.hasOwnProperty.call(r,'f')) u.factor=r.f;
  if(r.m!==undefined) u.mode=r.m; if(r.x!==undefined) u.special=r.x; if(r.c===1) u.cropBushel=true;
  return u;
}
function buildRatioUnits(descriptor,numerators,denominators) {
  const d=descriptor&&descriptor.derivation;
  if(!d || d.type!=='cartesian-ratio-units') throw new Error('Unsupported ratio descriptor.');
  const topMap=new Map(numerators.map(u=>[u.id,u])), bottomMap=new Map(denominators.map(u=>[u.id,u]));
  const result=[], seen=new Set();
  for(const topId of d.numeratorUnitIds) {
    const top=topMap.get(topId); if(!top) throw new Error(`Missing ratio numerator: ${topId}`);
    for(const bottomId of d.denominatorUnitIds) {
      const bottom=bottomMap.get(bottomId); if(!bottom) throw new Error(`Missing ratio denominator: ${bottomId}`);
      const id=`${top.id}_per_${bottom.id}`; if(seen.has(id)) continue; seen.add(id);
      const name=`${top.name} ${d.joiner||'per'} ${bottom.name}`, symbol=`${top.symbol}/${bottom.symbol}`, factor=top.factor/bottom.factor;
      if(!Number.isFinite(factor)||factor===0) throw new Error(`Invalid ratio factor: ${id}`);
      result.push({id,name,symbol,factor,dimension:d.dimension,definition:d.definition||`${name} conversion unit.`,aliases:genericAliases(id,name,symbol)});
    }
  }
  for(const extra of d.extras||[]) { const unit=expandUnitRecord(extra); if(seen.has(unit.id)) throw new Error(`Duplicate ratio extra: ${unit.id}`); seen.add(unit.id); result.push(unit); }
  const expected=Number(d.expectedGeneratedCount)+(d.extras||[]).length;
  if(result.length!==expected) throw new Error(`Ratio count mismatch: expected ${expected}, got ${result.length}.`);
  return result;
}
function normalizeSearch(value) { return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); }
function unitSearchText(unit) {
  if (!unit || typeof unit !== 'object') return '';
  if (!unit.searchText) unit.searchText = normalizeSearch([unit.id,unit.name,unit.symbol,unit.definition,...(unit.aliases||[])].join(' '));
  return unit.searchText;
}
function searchUnits(units, query) {
  if (!Array.isArray(units)) throw new TypeError('Unit search requires an array.');
  const q = normalizeSearch(query);
  return q ? units.filter(unit => unitSearchText(unit).includes(q)) : units.slice();
}
function trimExponent(value) { return value.replace(/e([+-])0+(\d+)/,'e$1$2'); }
function formatNumber(value) {
  if(!Number.isFinite(value)) return ''; if(Object.is(value,-0)) value=0;
  const abs=Math.abs(value), precision=12;
  if(abs!==0&&(abs<1e-6||abs>=1e12)) return trimExponent(value.toExponential(precision-1));
  return new Intl.NumberFormat('en-US',{maximumSignificantDigits:precision,maximumFractionDigits:precision}).format(value);
}
const CURRENCY_ALLOWED_FLAGS = Object.freeze(['managed_or_pegged','official_rate_may_differ_from_market']);
const CURRENCY_DAY_MS = 86400000;
function isRecord(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
function parseUtcDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10) !== value) return null;
  return ms;
}
function parseZonedTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  if (!parseUtcDate(value.slice(0,10))) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}
function sortedKeys(value) { return Object.keys(value).sort(); }
function sameStringSet(actual, expected) {
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}
function validateCurrencyRates(payload, currencyCodes, config, nowMs = Date.now()) {
  const fail = message => { throw new Error(message); };
  if (!isRecord(config) || config.rateSchemaVersion !== 2 || config.sourceMode !== 'blended-reference-rates-only' || config.fallbackPolicy !== 'never-use-seed-or-builtin-rates' || config.persistence !== 'do-not-store-rates-between-visits') fail('Currency registry policy is missing or unsupported.');
  if (config.attributionUrl !== 'https://frankfurter.dev' || typeof config.ratesUrl !== 'string' || !/^https:\/\/raw\.githubusercontent\.com\//.test(config.ratesUrl)) fail('Currency registry source configuration is invalid.');
  const policy = config.freshnessPolicy;
  if (!isRecord(policy) || policy.schemaVersion !== 2 || policy.base !== 'USD' || policy.pipelineWarningHours !== 36 || policy.pipelineRefuseHours !== 72 || policy.observationWarningDays !== 5 || policy.observationRefuseDays !== 7 || policy.futureRetrievedAllowedMinutes !== 10 || policy.allowSeedFallback !== false || policy.allowBuiltinFallback !== false || policy.persistRatesBetweenVisits !== false) fail('Currency freshness policy is invalid or unsupported.');
  if (!Array.isArray(currencyCodes) || !currencyCodes.length || currencyCodes.some(code => typeof code !== 'string' || !/^[A-Z]{3}$/.test(code)) || new Set(currencyCodes).size !== currencyCodes.length || !currencyCodes.includes('USD')) fail('Currency inventory is invalid.');
  if (!Number.isFinite(nowMs)) fail('Device clock is invalid.');
  if (!isRecord(payload) || payload.schema_version !== 2 || payload.base !== 'USD' || payload.rate_unit !== 'USD per 1 unit of the currency' || payload.provider !== 'frankfurter_v2' || payload.provider_name !== 'Frankfurter' || payload.provider_url !== 'https://frankfurter.dev') fail('Currency rates schema, base or provider is unsupported.');
  const retrievedAtMs = parseZonedTimestamp(payload.retrieved_at);
  if (retrievedAtMs === null) fail('Currency rates have a missing or invalid timezone-aware retrieval timestamp.');
  const futureMinutes = (retrievedAtMs - nowMs) / 60000;
  if (futureMinutes > policy.futureRetrievedAllowedMinutes) fail('Currency rates retrieval timestamp is too far in the future.');
  const pipelineAgeHours = Math.max(0, (nowMs - retrievedAtMs) / 3600000);
  if (pipelineAgeHours > policy.pipelineRefuseHours) fail('Currency reference-rate dataset is older than 72 hours.');
  const rates = payload.rates;
  const meta = payload.meta;
  if (!isRecord(rates) || !isRecord(meta)) fail('Currency rates or metadata section is missing.');
  const expectedKeys = currencyCodes.slice().sort();
  const rateKeys = sortedKeys(rates);
  const metaKeys = sortedKeys(meta);
  if (!sameStringSet(rateKeys, expectedKeys) || !sameStringSet(metaKeys, expectedKeys)) fail('Currency rates or metadata do not exactly cover the supported currency inventory.');
  if (rates.USD !== 1) fail('USD base rate must equal exactly 1.');
  const retrievedUtcDate = new Date(retrievedAtMs).toISOString().slice(0,10);
  const effectiveDates = [];
  for (const code of expectedKeys) {
    const rate = rates[code];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) fail(`Currency rate is missing or invalid: ${code}.`);
    const item = meta[code];
    if (!isRecord(item)) fail(`Currency metadata is missing or invalid: ${code}.`);
    if (code === 'USD') {
      if (item.status !== 'base' || Object.prototype.hasOwnProperty.call(item, 'date')) fail('USD metadata must identify the undated base currency.');
    } else {
      if (item.status !== 'reference' && item.status !== 'legacy_fixed_conversion') fail(`Currency metadata status is invalid: ${code}.`);
      const dateMs = parseUtcDate(item.date);
      if (dateMs === null) fail(`Currency observation date is missing or invalid: ${code}.`);
      if (item.date > retrievedUtcDate) fail(`Currency effective observation date is in the future: ${code}.`);
      effectiveDates.push(item.date);
      if (item.provider_date !== undefined && parseUtcDate(item.provider_date) === null) fail(`Currency provider audit date is invalid: ${code}.`);
    }
    if (item.flags !== undefined) {
      if (!Array.isArray(item.flags) || item.flags.some(flag => typeof flag !== 'string' || !CURRENCY_ALLOWED_FLAGS.includes(flag)) || new Set(item.flags).size !== item.flags.length) fail(`Currency flags are invalid: ${code}.`);
    }
    if (item.status === 'legacy_fixed_conversion') {
      if (typeof item.fixed_units_per_eur !== 'string' || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(item.fixed_units_per_eur) || !(Number(item.fixed_units_per_eur) > 0) || item.derived_from !== 'EUR') fail(`Legacy fixed-conversion metadata is invalid: ${code}.`);
      const expectedUsdPerUnit = rates.EUR / Number(item.fixed_units_per_eur);
      if (!Number.isFinite(expectedUsdPerUnit) || Math.abs(rate - expectedUsdPerUnit) > 1e-9 * Math.max(Math.abs(rate), Math.abs(expectedUsdPerUnit))) fail(`Legacy fixed-conversion rate is inconsistent with EUR: ${code}.`);
    }
  }
  const observationDate = parseUtcDate(payload.observation_date);
  const observationDateOldest = parseUtcDate(payload.observation_date_oldest);
  if (observationDate === null || observationDateOldest === null) fail('Currency dataset observation-date summary is missing or invalid.');
  const latestEffectiveDate = effectiveDates.reduce((latest, date) => date > latest ? date : latest, effectiveDates[0]);
  const oldestEffectiveDate = effectiveDates.reduce((oldest, date) => date < oldest ? date : oldest, effectiveDates[0]);
  if (payload.observation_date !== latestEffectiveDate || payload.observation_date_oldest !== oldestEffectiveDate) fail('Currency dataset observation-date summary does not match its currency metadata.');
  return Object.freeze({
    rates: Object.freeze({ ...rates }),
    meta: Object.freeze({ ...meta }),
    currencyCodes: Object.freeze(expectedKeys),
    retrievedAt: payload.retrieved_at,
    retrievedAtMs,
    pipelineAgeHours,
    pipelineState: pipelineAgeHours > policy.pipelineWarningHours ? 'warning' : 'normal',
    observationDate: payload.observation_date,
    observationDateOldest: payload.observation_date_oldest,
    providerName: payload.provider_name,
    attributionUrl: config.attributionUrl,
    policy
  });
}
function getCurrencyPairInfo(validated, fromCode, toCode, nowMs = Date.now(), currencyCodes = validated?.currencyCodes) {
  if (!Array.isArray(currencyCodes) || !currencyCodes.includes(fromCode) || !currencyCodes.includes(toCode)) throw new Error('Choose two supported currency codes.');
  if (fromCode === toCode) return { identity: true, allowed: true, pairDate: null, ageDays: 0, freshnessState: 'normal', warnings: [], notes: [] };
  if (!validated || !isRecord(validated.meta)) throw new Error('Currency reference rates are unavailable.');
  const selected = [fromCode, toCode].filter(code => code !== 'USD');
  const pairDate = selected.map(code => validated.meta[code].date).sort()[0];
  const pairDateMs = parseUtcDate(pairDate);
  if (pairDateMs === null || !Number.isFinite(nowMs)) throw new Error('Currency pair observation date is invalid.');
  const currentUtcDay = Date.parse(`${new Date(nowMs).toISOString().slice(0,10)}T00:00:00.000Z`);
  const ageDays = Math.max(0, Math.floor((currentUtcDay - pairDateMs) / CURRENCY_DAY_MS));
  const warnings = [];
  if (validated.pipelineState === 'warning') warnings.push('The published reference-rate dataset is more than 36 hours old.');
  if (ageDays > validated.policy.observationRefuseDays) return { identity: false, allowed: false, pairDate, ageDays, freshnessState: 'refused', warnings, notes: [], refusal: 'This currency pair has no sufficiently recent reference rate (older than 7 UTC calendar days).' };
  if (ageDays > validated.policy.observationWarningDays) warnings.push('This pair’s oldest reference observation is more than 5 UTC calendar days old.');
  const notes = [];
  for (const code of selected) {
    const item = validated.meta[code];
    if (item.status === 'legacy_fixed_conversion') notes.push(`${code} is a legacy fixed conversion derived from EUR at ${item.fixed_units_per_eur} units per EUR; it is not a current circulating-currency market rate.`);
    if (Array.isArray(item.flags) && item.flags.includes('managed_or_pegged')) notes.push(`${code} is managed or pegged; its official reference may reflect that arrangement.`);
    if (Array.isArray(item.flags) && item.flags.includes('official_rate_may_differ_from_market')) notes.push(`${code} official reference rate may differ from market exchange conditions.`);
  }
  return { identity: false, allowed: true, pairDate, ageDays, freshnessState: warnings.length ? 'warning' : 'normal', warnings, notes };
}
function convertCurrency(amount, fromCode, toCode, validated, currencyCodes = validated?.currencyCodes, nowMs = Date.now()) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) throw new Error('Enter a finite amount to convert.');
  if (!Array.isArray(currencyCodes) || !currencyCodes.includes(fromCode) || !currencyCodes.includes(toCode)) throw new Error('Choose two supported currency codes.');
  if (fromCode === toCode) return { value: amount, pair: getCurrencyPairInfo(null, fromCode, toCode, nowMs, currencyCodes) };
  if (!validated || !validated.rates) throw new Error('Currency reference rates are unavailable. No exchange-rate result was calculated.');
  const pair = getCurrencyPairInfo(validated, fromCode, toCode, nowMs, currencyCodes);
  if (!pair.allowed) throw new Error(pair.refusal);
  const value = amount * validated.rates[fromCode] / validated.rates[toCode];
  if (!Number.isFinite(value)) throw new Error('The currency conversion result is outside the finite numeric range.');
  return { value, pair };
}
function formatCurrencyLastChecked(retrievedAtMs) {
  if (!Number.isFinite(retrievedAtMs)) throw new Error('Invalid rate retrieval timestamp.');
  return new Date(retrievedAtMs).toISOString().replace('T',' ').replace(/\.\d{3}Z$/,' UTC');
}
async function fetchCurrencyRates(fetchImpl, url, config, currencyCodes, options = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('Fetch is unavailable in this browser.');
  if (typeof AbortController !== 'function') throw new Error('This browser cannot safely time out currency-rate requests.');
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 10000;
  const nowMs = options.nowMs === undefined ? Date.now() : options.nowMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response;
    try {
      response = await fetchImpl(url, { method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' }, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError') throw new Error('Currency reference-rate request timed out.');
      throw new Error('Could not retrieve currency reference rates. Check the connection and retry.');
    }
    if (!response || response.ok !== true) throw new Error(`Currency reference-rate request failed${response && Number.isInteger(response.status) ? ` (HTTP ${response.status})` : ''}.`);
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error('Currency reference-rate response was not valid JSON.'); }
    return validateCurrencyRates(payload, currencyCodes, config, nowMs);
  } finally {
    clearTimeout(timer);
  }
}
function convertUnits(category, amount, fromInput, toInput, context = {}, cropStandardLb = 60) {
  const scaled = (unit) => unit && unit.cropBushel && cropStandardLb !== 60
    ? { ...unit, factor: unit.factor / 60 * cropStandardLb }
    : unit;
  const from = scaled(fromInput);
  const to = scaled(toInput);
  if (from.id === to.id) return { ok: true, value: amount };

  const invalid = (message) => ({ ok: false, message });
  if (from.special === 'dbm' || to.special === 'dbm') {
    if (from.special === 'dbm') {
      const watts = Math.pow(10, amount / 10) / 1000;
      return { ok: true, value: watts / to.factor };
    }
    const watts = amount * from.factor;
    if (!(watts > 0)) return invalid('Power must be greater than zero to have a finite dBm value.');
    return { ok: true, value: 10 * Math.log10(watts * 1000) };
  }
  if (from.special === 'pace' || to.special === 'pace') {
    if (from.special === 'pace') {
      if (!(amount > 0)) return invalid('Pace must be greater than zero.');
      const metersPerSecond = from.factor / (amount * 60);
      if (to.special === 'pace') return { ok: true, value: to.factor / (metersPerSecond * 60) };
      return { ok: true, value: metersPerSecond / to.factor };
    }
    const metersPerSecond = amount * from.factor;
    if (!(metersPerSecond > 0)) return invalid('Speed must be greater than zero to have a finite pace.');
    return { ok: true, value: to.factor / (metersPerSecond * 60) };
  }
  if (from.special === 'wavenumber' && to.dimension === 'length') {
    if (!(amount > 0)) return invalid('Wavenumber must be greater than zero to have a finite wavelength.');
    return { ok: true, value: 1 / (100 * amount) / to.factor };
  }
  if (to.special === 'wavenumber' && from.dimension === 'length') {
    const meters = amount * from.factor;
    if (!(meters > 0)) return invalid('Wavelength must be greater than zero to have a finite wavenumber.');
    return { ok: true, value: 1 / (100 * meters) };
  }

  if (category.type === 'linear' || category.type === 'currency') {
    return { ok: true, value: amount * from.factor / to.factor };
  }
  if (category.type === 'temperature') {
    const toKelvin = (value, unitId) => {
      if (unitId === 'celsius') return value + 273.15;
      if (unitId === 'fahrenheit') return (value - 32) * 5 / 9 + 273.15;
      if (unitId === 'rankine') return value * 5 / 9;
      if (unitId === 'delisle') return 373.15 - value * 2 / 3;
      if (unitId === 'newton_temperature') return value * 100 / 33 + 273.15;
      if (unitId === 'reaumur') return value * 5 / 4 + 273.15;
      if (unitId === 'romer') return (value - 7.5) * 40 / 21 + 273.15;
      return value;
    };
    const fromKelvin = (value, unitId) => {
      if (unitId === 'celsius') return value - 273.15;
      if (unitId === 'fahrenheit') return (value - 273.15) * 9 / 5 + 32;
      if (unitId === 'rankine') return value * 9 / 5;
      if (unitId === 'delisle') return (373.15 - value) * 3 / 2;
      if (unitId === 'newton_temperature') return (value - 273.15) * 33 / 100;
      if (unitId === 'reaumur') return (value - 273.15) * 4 / 5;
      if (unitId === 'romer') return (value - 273.15) * 21 / 40 + 7.5;
      return value;
    };
    return { ok: true, value: fromKelvin(toKelvin(amount, from.id), to.id) };
  }
  if (category.type === 'multi') {
    if (from.dimension !== to.dimension) return invalid('incompatible families');
    return { ok: true, value: amount * from.factor / to.factor };
  }
  if (category.type === 'electricity') {
    if (from.dimension === to.dimension) return { ok: true, value: amount * from.factor / to.factor };
    const positive = (key) => Number.isFinite(Number(context[key])) && Number(context[key]) > 0 ? Number(context[key]) : 0;
    const source = amount * from.factor;
    const voltage = positive('voltage');
    const current = positive('current');
    const resistance = positive('resistance');
    const hours = positive('hours');
    const seconds = hours * 3600;
    const baseByDimension = {};
    if (from.dimension === 'voltage') {
      baseByDimension.voltage = source;
      if (resistance) baseByDimension.current = source / resistance;
      if (current) baseByDimension.resistance = source / current;
      if (current) baseByDimension.power = source * current;
    }
    if (from.dimension === 'current') {
      baseByDimension.current = source;
      if (resistance) baseByDimension.voltage = source * resistance;
      if (voltage) baseByDimension.resistance = voltage / source;
      if (voltage) baseByDimension.power = voltage * source;
    }
    if (from.dimension === 'resistance') {
      baseByDimension.resistance = source;
      if (voltage) baseByDimension.current = voltage / source;
      if (current) baseByDimension.voltage = current * source;
      if (voltage) baseByDimension.power = voltage * voltage / source;
      if (current) baseByDimension.power = current * current * source;
    }
    if (from.dimension === 'power') {
      baseByDimension.power = source;
      if (current) baseByDimension.voltage = source / current;
      if (voltage) baseByDimension.current = source / voltage;
      if (voltage) baseByDimension.resistance = voltage * voltage / source;
    }
    if (from.dimension === 'energy') {
      baseByDimension.energy = source;
      if (seconds) baseByDimension.power = source / seconds;
    }
    if (baseByDimension.power && seconds) baseByDimension.energy = baseByDimension.power * seconds;
    const value = baseByDimension[to.dimension];
    if (!Number.isFinite(value)) return invalid('missing electrical context');
    return { ok: true, value: value / to.factor };
  }
  if (category.type === 'fuel') {
    const base = from.mode === 'consumption' ? 1 / (amount * from.factor) : amount * from.factor;
    const value = to.mode === 'consumption' ? 1 / (base * to.factor) : base / to.factor;
    if (!Number.isFinite(value)) return invalid('non-finite fuel economy result');
    return { ok: true, value };
  }
  return invalid('unsupported category type');
}
const PHASE3_CATEGORY_IDS = Object.freeze([
  'length','area','volume','weight','temperature','time','speed','pressure','energy','power','force','torque',
  'frequency','digital','angle','fuel_economy','density','flow','electricity','radiation','chemistry','agriculture',
  'cooking','astronomy','engineering','scientific'
]);
const PHASE4_CATEGORY_IDS = Object.freeze([...PHASE3_CATEGORY_IDS, 'currency']);
const ELECTRICITY_BASE_UNIT_IDS = Object.freeze({
  voltage: 'volt', current: 'ampere', resistance: 'ohm', charge: 'coulomb', capacitance: 'farad',
  conductance: 'siemens', inductance: 'henry', power: 'watt', energy: 'watt_hour',
  magnetic_flux_density: 'tesla', magnetic_flux: 'weber'
});
const CONTEXT_FIELD_LABELS = Object.freeze({
  voltage: 'Voltage', current: 'Current', resistance: 'Resistance', hours: 'Time'
});
function familyIdsForUnit(unit, familyOverrides = {}) {
  const override = familyOverrides && familyOverrides[unit.id];
  return Array.isArray(override) && override.length ? override.slice() : [unit.dimension || 'value'];
}
function getElectricityRule(config, fromFamilyId, toFamilyId) {
  if (!config || fromFamilyId === toFamilyId) return null;
  return (config.crossFamilyRules || []).find(rule => rule.from === fromFamilyId && rule.to === toFamilyId) || null;
}
function isElectricityFamilyPairAllowed(config, fromFamilyId, toFamilyId) {
  return fromFamilyId === toFamilyId || !!getElectricityRule(config, fromFamilyId, toFamilyId);
}
function allowedElectricityToFamilies(config, fromFamilyId, orderedFamilyIds) {
  const allowed = new Set([fromFamilyId]);
  for (const rule of (config && config.crossFamilyRules) || []) {
    if (rule.from === fromFamilyId) allowed.add(rule.to);
  }
  return orderedFamilyIds.filter(id => allowed.has(id));
}
function isElectricityContextValid(rule, context = {}) {
  if (!rule) return true;
  const positive = key => Number.isFinite(Number(context[key])) && Number(context[key]) > 0;
  if (Array.isArray(rule.requires) && !rule.requires.every(positive)) return false;
  if (Array.isArray(rule.alternatives) && !rule.alternatives.some(group => group.every(positive))) return false;
  return true;
}
function electricityContextDescription(rule) {
  if (!rule) return '';
  const label = key => CONTEXT_FIELD_LABELS[key] || key;
  const parts = [];
  if (Array.isArray(rule.requires) && rule.requires.length) {
    parts.push(`Required: ${rule.requires.map(label).join(', ')}.`);
  }
  if (Array.isArray(rule.alternatives) && rule.alternatives.length) {
    const groups = rule.alternatives.map(group => group.map(label).join(' and '));
    parts.push(`Provide ${groups.join(' or ')}.`);
  }
  if (rule.from === 'resistance' && ['power', 'energy'].includes(rule.to)) {
    parts.push('When both current and voltage are supplied, current takes precedence.');
  }
  return parts.join(' ');
}
const api=Object.freeze({
  PHASE2_CATEGORY_IDS,
  PHASE3_CATEGORY_IDS,
  PHASE4_CATEGORY_IDS,
  ELECTRICITY_BASE_UNIT_IDS,
  convertUnits,
  buildRatioUnits,
  expandUnitRecord,
  genericAliases,
  normalizeSearch,
  searchUnits,
  formatNumber,
  familyIdsForUnit,
  getElectricityRule,
  isElectricityFamilyPairAllowed,
  allowedElectricityToFamilies,
  isElectricityContextValid,
  electricityContextDescription,
  validateCurrencyRates,
  getCurrencyPairInfo,
  convertCurrency,
  formatCurrencyLastChecked,
  fetchCurrencyRates
});
if(typeof module==='object'&&module.exports) module.exports=api;
if(global) global.UCWidgetCore=api;
if(typeof document==='undefined'||typeof window==='undefined') return;

function boot(){
  const $ = id => document.getElementById(id);
  const el = {
    root: $('ucWidget'), category: $('categorySelect'), amount: $('amountInput'),
    from: $('fromButton'), to: $('toButton'), fromName: $('fromName'), fromSymbol: $('fromSymbol'),
    toName: $('toName'), toSymbol: $('toSymbol'), swap: $('swapButton'), result: $('resultValue'),
    resultUnit: $('resultUnit'), message: $('resultMessage'), note: $('categoryNote'), status: $('widgetStatus'),
    menu: $('pickerMenu'), pickerTitle: $('pickerTitle'), search: $('pickerSearch'), list: $('pickerResults'), hint: $('pickerHint'),
    familyPanel: $('familyPanel'), familySelect: $('familySelect'), familyHelp: $('familyHelp'),
    electricityFamilyPanel: $('electricityFamilyPanel'), fromFamilySelect: $('fromFamilySelect'), toFamilySelect: $('toFamilySelect'),
    contextPanel: $('electricityContextPanel'), contextNotice: $('contextNotice'), contextRule: $('contextRule'),
    contextInputs: {
      voltage: $('contextVoltage'), current: $('contextCurrent'), resistance: $('contextResistance'), hours: $('contextHours')
    },
    cropPanel: $('cropPanel'), cropSelect: $('cropStandardSelect'),
    currencyPanel: $('currencyPanel'), currencyDisclosure: $('currencyDisclosure'), currencyStatus: $('currencyStatus'),
    currencyMetadata: $('currencyMetadata'), currencyNotes: $('currencyNotes'), currencyRetry: $('currencyRetry'),
    embedPanel: $('embedPanel'), embedCopyStatus: $('embedCopyStatus')
  };
  if (Object.values(el).some(x => !x) || Object.values(el.contextInputs).some(x => !x)) {
    console.error('Universal Converter widget: missing interface element.');
    return;
  }

  const state = {
    index: null, meta: new Map(), cache: new Map(), payloads: new Map(),
    category: null, units: [], unitMap: new Map(), familyOverrides: {},
    familyId: null, fromFamily: null, toFamily: null,
    fromId: null, toId: null, side: null, anchor: null, filtered: [],
    electricityConfig: null, context: {}, contextEdited: false,
    cropConfig: null, cropStandardLb: 60,
    currencyConfig: null, currencyCodes: [], currencyRates: null, currencyLoading: false,
    currencyError: '', currencyPromise: null, currencyRequestId: 0
  };

  const setStatus = (message, kind = 'info') => {
    el.status.textContent = message || '';
    el.status.hidden = !message;
    el.status.dataset.kind = kind;
  };
  const setMessage = (message, kind = 'info') => {
    el.message.textContent = message || '';
    el.message.hidden = !message;
    el.message.dataset.kind = kind;
  };
  async function fetchJson(file) {
    const url = new URL(`data/${file}`, window.location.href);
    url.searchParams.set('v', WIDGET_ASSET_VERSION);
    const response = await fetch(url.href, { credentials: 'same-origin', cache: 'force-cache' });
    if (!response.ok) throw new Error(`Could not load ${file} (HTTP ${response.status}).`);
    return response.json();
  }
  function categoryUnits(id) {
    if (state.cache.has(id)) return state.cache.get(id);
    const promise = (async () => {
      const meta = state.meta.get(id);
      if (!meta) throw new Error(`Unknown category: ${id}`);
      const payload = await fetchJson(meta.dataFile);
      if (payload.schemaVersion !== 1) throw new Error(`Unsupported data version: ${id}`);
      state.payloads.set(id, payload);
      if (meta.dataKind === 'ratio-descriptor') {
        const d = payload.derivation;
        const [top, bottom] = await Promise.all([categoryUnits(d.numeratorCategoryId), categoryUnits(d.denominatorCategoryId)]);
        const units = buildRatioUnits(payload, top, bottom);
        if (units.length !== meta.unitCount) throw new Error(`${id}: expected ${meta.unitCount} units; got ${units.length}.`);
        return units;
      }
      if (!Array.isArray(payload.units)) throw new Error(`Missing unit list: ${id}`);
      const units = payload.units.map(expandUnitRecord);
      if (units.length !== meta.unitCount) throw new Error(`${id}: expected ${meta.unitCount} units; got ${units.length}.`);
      return units;
    })();
    state.cache.set(id, promise);
    promise.catch(() => state.cache.delete(id));
    return promise;
  }
  const label = meta => String(meta.name || meta.id).replace(/\s+Converter$/i, '');
  const familyLabel = (meta, familyId) => meta.families?.find(item => item.id === familyId)?.label || familyId;
  const unitFamilyIds = unit => familyIdsForUnit(unit, state.familyOverrides);
  function unitsForFamily(familyId) {
    return state.units.filter(unit => unitFamilyIds(unit).includes(familyId));
  }
  function unitsForSide(side) {
    if (state.category?.type === 'multi') return unitsForFamily(state.familyId);
    if (state.category?.type === 'electricity') {
      const familyId = side === 'from' ? state.fromFamily : state.toFamily;
      return state.units.filter(unit => unit.dimension === familyId);
    }
    return state.units;
  }
  function chooseUnitId(familyUnits, preferredId) {
    if (preferredId && familyUnits.some(unit => unit.id === preferredId)) return preferredId;
    if (!familyUnits.length) return null;
    const finite = familyUnits.filter(unit => Number.isFinite(unit.factor) && unit.factor > 0);
    if (finite.length) {
      return finite.reduce((best, unit) => {
        const score = Math.abs(Math.log10(unit.factor));
        return score < best.score ? { id: unit.id, score } : best;
      }, { id: finite[0].id, score: Math.abs(Math.log10(finite[0].factor)) }).id;
    }
    return familyUnits[0].id;
  }
  function populateSelect(select, families, selectedId) {
    select.replaceChildren();
    for (const family of families) {
      const option = document.createElement('option');
      option.value = family.id;
      option.textContent = family.label;
      select.appendChild(option);
    }
    select.value = selectedId || families[0]?.id || '';
  }
  function currentAllowedElectricityToFamilies() {
    const familyIds = (state.category?.families || []).map(item => item.id);
    return allowedElectricityToFamilies(state.electricityConfig, state.fromFamily, familyIds);
  }
  function updateFamilyControls() {
    const isMulti = state.category?.type === 'multi';
    const isElectricity = state.category?.type === 'electricity';
    el.familyPanel.hidden = !isMulti;
    el.electricityFamilyPanel.hidden = !isElectricity;
    if (isMulti) {
      populateSelect(el.familySelect, state.category.families || [], state.familyId);
      const count = unitsForFamily(state.familyId).length;
      el.familyHelp.textContent = `${count.toLocaleString('en-US')} compatible units in this family.`;
    }
    if (isElectricity) {
      populateSelect(el.fromFamilySelect, state.category.families || [], state.fromFamily);
      const allowed = currentAllowedElectricityToFamilies().map(id => ({
        id, label: familyLabel(state.category, id)
      }));
      populateSelect(el.toFamilySelect, allowed, state.toFamily);
      el.fromFamilySelect.value = state.fromFamily;
      el.toFamilySelect.value = state.toFamily;
    }
    renderCropPanel();
    renderElectricityContext();
  }
  function unit(side) {
    return state.unitMap.get(side === 'from' ? state.fromId : state.toId) || null;
  }
  function canSwap() {
    if (!state.fromId || !state.toId) return false;
    if (state.category?.type !== 'electricity') return true;
    return isElectricityFamilyPairAllowed(state.electricityConfig, state.toFamily, state.fromFamily);
  }
  function renderButtons() {
    const from = unit('from');
    const to = unit('to');
    el.fromName.textContent = from ? from.name : 'Choose a unit';
    const currencyDisplay = state.category?.id === 'currency';
    el.fromSymbol.textContent = from ? (currencyDisplay ? `${from.symbol} · ${from.id}` : from.symbol) : '';
    el.toName.textContent = to ? to.name : 'Choose a unit';
    el.toSymbol.textContent = to ? (currencyDisplay ? `${to.symbol} · ${to.id}` : to.symbol) : '';
    el.from.setAttribute('aria-label', from ? `From: ${from.name}, ${currencyDisplay ? from.id + ', ' : ''}${from.symbol}` : 'Choose source unit');
    el.to.setAttribute('aria-label', to ? `To: ${to.name}, ${currencyDisplay ? to.id + ', ' : ''}${to.symbol}` : 'Choose destination unit');
    el.from.disabled = !from;
    el.to.disabled = !to;
    el.swap.disabled = !(from && to && canSwap());
  }
  function renderCropPanel() {
    const flagged = !!(unit('from')?.cropBushel || unit('to')?.cropBushel);
    el.cropPanel.hidden = !(state.category?.id === 'agriculture' && flagged);
    if (!state.cropConfig || el.cropPanel.hidden) return;
    const options = state.cropConfig.options || [];
    el.cropSelect.replaceChildren();
    for (const item of options) {
      const option = document.createElement('option');
      option.value = String(item.poundsPerBushel);
      option.textContent = `${item.poundsPerBushel} lb — ${item.label}`;
      el.cropSelect.appendChild(option);
    }
    el.cropSelect.value = String(state.cropStandardLb);
  }
  function renderElectricityContext() {
    const crossFamily = state.category?.type === 'electricity' && state.fromFamily !== state.toFamily;
    el.contextPanel.hidden = !crossFamily;
    if (!crossFamily) return;
    for (const [key, input] of Object.entries(el.contextInputs)) {
      if (document.activeElement !== input) input.value = state.context[key] ?? '';
    }
    const rule = getElectricityRule(state.electricityConfig, state.fromFamily, state.toFamily);
    el.contextRule.textContent = electricityContextDescription(rule);
    el.contextNotice.textContent = state.contextEdited
      ? 'Your context values are being used. Each required value must be greater than zero.'
      : (state.electricityConfig?.defaultsNotice || 'Using default context values; adjust them to match your calculation.');
  }
  function renderCurrencyPanel() {
    const active = state.category?.id === 'currency';
    el.currencyPanel.hidden = !active;
    if (!active) return;
    el.currencyDisclosure.textContent = 'Reference rates, not live market quotes.';
    el.currencyRetry.hidden = !state.currencyError;
    el.currencyRetry.disabled = state.currencyLoading;
    el.currencyMetadata.replaceChildren();
    el.currencyNotes.replaceChildren();
    if (state.currencyLoading) {
      el.currencyStatus.textContent = 'Loading validated Frankfurter reference rates…';
      el.currencyStatus.dataset.kind = 'loading';
      return;
    }
    if (state.currencyError) {
      el.currencyStatus.textContent = `${state.currencyError} No fallback or partial rates are used.`;
      el.currencyStatus.dataset.kind = 'error';
      return;
    }
    if (!state.currencyRates) {
      el.currencyStatus.textContent = 'Choose the same currency for an identity conversion, or retry to load reference rates.';
      el.currencyStatus.dataset.kind = 'info';
      return;
    }
    const from = unit('from');
    const to = unit('to');
    if (!from || !to || from.id === to.id) {
      el.currencyStatus.textContent = from && to && from.id === to.id
        ? 'Same-currency identity conversion; no reference-rate lookup is required for this pair.'
        : 'Validated reference rates are ready.';
      el.currencyStatus.dataset.kind = 'info';
      return;
    }
    let pair;
    try { pair = getCurrencyPairInfo(state.currencyRates, from.id, to.id, Date.now(), state.currencyCodes); }
    catch (error) {
      el.currencyStatus.textContent = error.message;
      el.currencyStatus.dataset.kind = 'error';
      return;
    }
    const checked = formatCurrencyLastChecked(state.currencyRates.retrievedAtMs);
    const line = document.createElement('p');
    line.className = 'currency-metadata-line';
    line.append(document.createTextNode(`Reference-rate date: ${pair.pairDate} · Last checked: ${checked} · Source: `));
    const source = document.createElement('a');
    source.href = state.currencyRates.attributionUrl;
    source.target = '_blank';
    source.rel = 'noopener';
    source.textContent = 'Frankfurter';
    line.append(source, document.createTextNode('.'));
    el.currencyMetadata.appendChild(line);
    const messages = [...pair.warnings];
    if (!pair.allowed && pair.refusal) messages.push(pair.refusal);
    if (messages.length) {
      el.currencyStatus.textContent = messages.join(' ');
      el.currencyStatus.dataset.kind = pair.allowed ? 'warning' : 'error';
    } else {
      el.currencyStatus.textContent = 'Reference-rate data validated for this currency pair.';
      el.currencyStatus.dataset.kind = 'ready';
    }
    for (const note of pair.notes) {
      const item = document.createElement('li');
      item.textContent = note;
      el.currencyNotes.appendChild(item);
    }
  }
  async function loadCurrencyRates(force) {
    if (state.currencyPromise && !force) return state.currencyPromise;
    if (!state.currencyConfig || !state.currencyCodes.length) {
      state.currencyError = 'Currency source configuration is unavailable.';
      renderCurrencyPanel();
      renderResult();
      return null;
    }
    const requestId = ++state.currencyRequestId;
    state.currencyLoading = true;
    state.currencyError = '';
    if (force) state.currencyRates = null;
    renderCurrencyPanel();
    renderResult();
    const promise = fetchCurrencyRates(fetch, state.currencyConfig.ratesUrl, state.currencyConfig, state.currencyCodes, { timeoutMs: 10000 })
      .then(validated => {
        if (requestId === state.currencyRequestId) {
          state.currencyRates = validated;
          state.currencyError = '';
        }
        return validated;
      })
      .catch(error => {
        if (requestId === state.currencyRequestId) {
          state.currencyRates = null;
          state.currencyError = error.message || 'Currency reference rates are unavailable.';
        }
        return null;
      })
      .finally(() => {
        if (requestId === state.currencyRequestId) {
          state.currencyLoading = false;
          state.currencyPromise = null;
          if (state.category?.id === 'currency') {
            renderCurrencyPanel();
            renderResult();
          }
        }
      });
    state.currencyPromise = promise;
    return promise;
  }

  function renderResult() {
    const raw = el.amount.value.trim();
    const from = unit('from');
    const to = unit('to');
    if (!from || !to) {
      el.result.textContent = '—';
      el.resultUnit.textContent = '';
      setMessage('Choose source and destination units.', 'error');
      return;
    }
    if (!raw) {
      el.result.textContent = '—';
      el.resultUnit.textContent = '';
      setMessage('Enter a number to convert.');
      return;
    }
    if (!/^[+-]?(?:(?:\d+(?:\.\d*)?)|(?:\.\d+))(?:[eE][+-]?\d+)?$/.test(raw)) {
      el.result.textContent = '—';
      el.resultUnit.textContent = '';
      setMessage('Enter a valid number, such as 12.5 or 1.2e3.', 'error');
      return;
    }
    const amount = Number(raw);
    if (!Number.isFinite(amount)) {
      el.result.textContent = '—';
      el.resultUnit.textContent = '';
      setMessage('Enter a finite number.', 'error');
      return;
    }
    let context = state.context;
    if (state.category?.type === 'electricity' && state.fromFamily !== state.toFamily) {
      const rule = getElectricityRule(state.electricityConfig, state.fromFamily, state.toFamily);
      if (!rule || !isElectricityContextValid(rule, context)) {
        el.result.textContent = '—';
        el.resultUnit.textContent = '';
        setMessage('Enter positive values for the required electrical context inputs.', 'error');
        return;
      }
    }
    if (state.category?.id === 'currency') {
      try {
        const converted = convertCurrency(amount, from.id, to.id, state.currencyRates, state.currencyCodes, Date.now());
        el.result.textContent = formatNumber(converted.value);
        el.resultUnit.textContent = `${to.symbol} · ${to.id}`;
        setMessage('');
      } catch (error) {
        el.result.textContent = '—';
        el.resultUnit.textContent = '';
        setMessage(error.message || 'Currency conversion is unavailable.', 'error');
      }
      renderCurrencyPanel();
      return;
    }
    const result = convertUnits(state.category, amount, from, to, context, state.cropStandardLb);
    if (!result || !result.ok || !Number.isFinite(result.value)) {
      el.result.textContent = '—';
      el.resultUnit.textContent = '';
      setMessage(result && result.message ? result.message : 'This conversion is unavailable for the entered value.', 'error');
      return;
    }
    el.result.textContent = formatNumber(result.value);
    el.resultUnit.textContent = to.symbol;
    setMessage('');
  }
  function renderOptions(query) {
    el.list.replaceChildren();
    const visibleUnits = unitsForSide(state.side);
    const matches = searchUnits(visibleUnits, query);
    state.filtered = matches;
    if (!matches.length) {
      const empty = document.createElement('div');
      empty.className = 'picker-empty';
      empty.textContent = 'No matching units in this family. Try a name, symbol or alias.';
      el.list.appendChild(empty);
      el.hint.textContent = '';
      return;
    }
    const q = normalizeSearch(query);
    const limit = q ? MAX_SEARCH_RESULTS : MAX_INITIAL_RATIO_RESULTS;
    const visible = matches.slice(0, limit);
    for (const item of visible) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'picker-option';
      button.dataset.unitId = item.id;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(item.id === (state.side === 'from' ? state.fromId : state.toId)));
      const name = document.createElement('span');
      name.className = 'picker-option-name';
      name.textContent = item.name;
      const symbol = document.createElement('span');
      symbol.className = 'picker-option-symbol';
      symbol.textContent = state.category?.id === 'currency' ? `${item.symbol} · ${item.id}` : item.symbol;
      button.append(name, symbol);
      el.list.appendChild(button);
    }
    if (matches.length > visible.length) {
      const more = document.createElement('div');
      more.className = 'picker-empty picker-more';
      more.textContent = `Showing ${visible.length} of ${matches.length.toLocaleString('en-US')} matches. Refine your search.`;
      el.list.appendChild(more);
    }
    el.hint.textContent = !q && visibleUnits.length > MAX_INITIAL_RATIO_RESULTS
      ? `Search all ${visibleUnits.length.toLocaleString('en-US')} compatible units by name, symbol, alias or definition.`
      : `${matches.length.toLocaleString('en-US')} matching unit${matches.length === 1 ? '' : 's'}.`;
  }
  function positionMenu(anchor) {
    const rect = anchor.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const width = Math.min(Math.max(rect.width, 236), Math.max(180, viewportWidth - 16));
    const left = Math.min(Math.max(8, rect.left), Math.max(8, viewportWidth - width - 8));
    const below = Math.max(80, viewportHeight - rect.bottom - 12);
    const above = Math.max(80, rect.top - 12);
    const down = below >= Math.min(190, above) || below >= above;
    const available = down ? below : above;
    const height = Math.min(300, Math.max(80, available));
    const top = down ? Math.min(viewportHeight - height - 8, rect.bottom + 6) : Math.max(8, rect.top - height - 6);
    Object.assign(el.menu.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }
  function closePicker(restore) {
    if (el.menu.hidden) return;
    el.menu.hidden = true;
    el.from.setAttribute('aria-expanded', 'false');
    el.to.setAttribute('aria-expanded', 'false');
    const anchor = state.anchor;
    state.side = null;
    state.anchor = null;
    if (restore && anchor) anchor.focus();
  }
  function openPicker(side) {
    if (!unitsForSide(side).length) return;
    if (!el.menu.hidden && state.side === side) {
      closePicker(true);
      return;
    }
    state.side = side;
    state.anchor = side === 'from' ? el.from : el.to;
    el.from.setAttribute('aria-expanded', String(side === 'from'));
    el.to.setAttribute('aria-expanded', String(side === 'to'));
    el.pickerTitle.textContent = side === 'from' ? 'Choose source unit' : 'Choose destination unit';
    el.search.value = '';
    el.menu.hidden = false;
    positionMenu(state.anchor);
    renderOptions('');
    el.search.focus();
  }
  function pick(id) {
    const selected = state.unitMap.get(id);
    if (!selected || !state.side || !unitsForSide(state.side).some(item => item.id === id)) return;
    if (state.side === 'from') state.fromId = id;
    else state.toId = id;
    closePicker(false);
    renderButtons();
    renderCropPanel();
    renderElectricityContext();
    renderResult();
  }
  function resetMultiFamily(familyId) {
    state.familyId = familyId;
    const compatible = unitsForFamily(familyId);
    state.fromId = chooseUnitId(compatible, state.category.defaultFrom);
    state.toId = chooseUnitId(compatible, state.category.defaultTo);
    if (state.toId === state.fromId && compatible.length > 1) state.toId = compatible.find(item => item.id !== state.fromId).id;
  }
  function resetElectricityFromFamily(familyId) {
    state.fromFamily = familyId;
    const allowed = currentAllowedElectricityToFamilies();
    if (!allowed.includes(state.toFamily)) state.toFamily = familyId;
    const fromUnits = unitsForSide('from');
    state.fromId = chooseUnitId(fromUnits, ELECTRICITY_BASE_UNIT_IDS[familyId] || state.category.defaultFrom);
    const toUnits = unitsForSide('to');
    state.toId = chooseUnitId(toUnits, state.toFamily === state.fromFamily ? state.category.defaultTo : ELECTRICITY_BASE_UNIT_IDS[state.toFamily]);
    updateFamilyControls();
    renderButtons();
    renderResult();
  }
  function resetElectricityToFamily(familyId) {
    const allowed = currentAllowedElectricityToFamilies();
    if (!allowed.includes(familyId)) return;
    state.toFamily = familyId;
    const toUnits = unitsForSide('to');
    state.toId = chooseUnitId(toUnits, state.toFamily === state.fromFamily ? state.category.defaultTo : ELECTRICITY_BASE_UNIT_IDS[state.toFamily]);
    updateFamilyControls();
    renderButtons();
    renderResult();
  }
  async function changeCategory(id) {
    const meta = state.meta.get(id);
    if (!meta || !PHASE4_CATEGORY_IDS.includes(id)) return;
    setStatus(`Loading ${label(meta)} units…`);
    el.category.disabled = true;
    el.from.disabled = el.to.disabled = el.swap.disabled = true;
    closePicker(false);
    try {
      const units = await categoryUnits(id);
      if (!units.length) throw new Error(`${id} has no units.`);
      const payload = state.payloads.get(id) || {};
      state.category = meta;
      state.units = units;
      state.unitMap = new Map(units.map(item => [item.id, item]));
      state.familyOverrides = payload.familyOverrides || {};
      state.electricityConfig = payload.electricity || null;
      state.cropConfig = payload.cropStandard || null;
      state.cropStandardLb = Number(state.cropConfig?.defaultPoundsPerBushel || 60);
      state.currencyConfig = id === 'currency' ? payload.currency || null : state.currencyConfig;
      state.currencyCodes = id === 'currency' ? units.map(item => item.id) : state.currencyCodes;
      state.context = { ...(state.electricityConfig?.contextDefaults || {}) };
      state.contextEdited = false;
      state.familyId = null;
      state.fromFamily = null;
      state.toFamily = null;
      if (meta.type === 'multi') {
        const familyId = meta.defaultFamilyId || meta.families?.[0]?.id;
        if (!familyId || !units.some(item => unitFamilyIds(item).includes(familyId))) throw new Error(`${id}: missing default family.`);
        resetMultiFamily(familyId);
      } else if (meta.type === 'electricity') {
        const defaultFrom = state.unitMap.get(meta.defaultFrom);
        const defaultTo = state.unitMap.get(meta.defaultTo);
        if (!state.electricityConfig || !defaultFrom || !defaultTo) throw new Error('Electricity configuration is incomplete.');
        state.fromFamily = defaultFrom.dimension;
        state.toFamily = defaultTo.dimension;
        const allowed = currentAllowedElectricityToFamilies();
        if (!allowed.includes(state.toFamily)) state.toFamily = state.fromFamily;
        state.fromId = chooseUnitId(unitsForSide('from'), meta.defaultFrom);
        state.toId = chooseUnitId(unitsForSide('to'), meta.defaultTo);
      } else {
        state.fromId = state.unitMap.has(meta.defaultFrom) ? meta.defaultFrom : units[0].id;
        state.toId = state.unitMap.has(meta.defaultTo) ? meta.defaultTo : (units[1] || units[0]).id;
      }
      el.note.textContent = meta.note || meta.description || '';
      updateFamilyControls();
      renderButtons();
      el.currencyPanel.hidden = id !== 'currency';
      renderResult();
      setStatus('');
      el.root.setAttribute('aria-busy', 'false');
      if (id === 'currency' && !state.currencyRates && !state.currencyPromise) void loadCurrencyRates(false);
    } catch (error) {
      state.category = null;
      state.units = [];
      state.unitMap = new Map();
      state.fromId = state.toId = null;
      el.result.textContent = '—';
      el.resultUnit.textContent = '';
      el.note.textContent = '';
      el.familyPanel.hidden = true;
      el.electricityFamilyPanel.hidden = true;
      el.contextPanel.hidden = true;
      el.cropPanel.hidden = true;
      el.currencyPanel.hidden = true;
      setMessage(error.message || 'The selected converter could not be loaded.', 'error');
      setStatus('Could not load this converter. Check your connection and try again.', 'error');
      el.root.setAttribute('aria-busy', 'false');
    } finally {
      el.category.disabled = false;
    }
  }
  async function init() {
    try {
      setStatus('Loading converter…');
      const index = await fetchJson('categories.json');
      if (index.schemaVersion !== 1 || !Array.isArray(index.categories)) throw new Error('Unsupported converter data index.');
      state.index = index;
      state.meta = new Map(index.categories.map(item => [item.id, item]));
      const missing = PHASE4_CATEGORY_IDS.filter(id => !state.meta.has(id));
      if (missing.length) throw new Error(`Category index is missing: ${missing.join(', ')}.`);
      populateCategories();
      el.category.value = 'length';
      await changeCategory('length');
    } catch (error) {
      setStatus(error.message || 'The converter could not be initialized.', 'error');
      el.root.setAttribute('aria-busy', 'false');
      el.category.disabled = true;
      el.from.disabled = el.to.disabled = el.swap.disabled = true;
    }
  }
  function populateCategories() {
    el.category.replaceChildren();
    for (const id of PHASE4_CATEGORY_IDS) {
      const item = state.meta.get(id);
      if (!item) throw new Error(`Missing Phase 3 category: ${id}`);
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = label(item);
      el.category.appendChild(option);
    }
    if (el.category.options.length !== 27) throw new Error('Expected 27 available categories.');
  }

  el.category.addEventListener('change', () => changeCategory(el.category.value));
  el.currencyRetry.addEventListener('click', () => { void loadCurrencyRates(true); });
  el.embedPanel.addEventListener('click', async event => {
    const button = event.target.closest('.embed-copy-button');
    if (!button) return;
    const code = $(button.dataset.copyTarget);
    if (!code) {
      el.embedCopyStatus.textContent = 'That embed snippet could not be found. Select the code manually.';
      return;
    }
    const value = code.textContent || '';
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch (_) { /* Use the selection-based fallback below. */ }
    }
    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      try { copied = document.execCommand('copy') === true; } catch (_) { copied = false; }
      textarea.remove();
    }
    if (copied) {
      const originalLabel = button.dataset.originalLabel || button.textContent;
      button.dataset.originalLabel = originalLabel;
      button.textContent = 'Copied';
      el.embedCopyStatus.textContent = 'Code copied. Paste it into your website’s HTML or Custom Code block.';
      window.setTimeout(() => { button.textContent = originalLabel; }, 1800);
    } else {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(code);
      selection.removeAllRanges();
      selection.addRange(range);
      el.embedCopyStatus.textContent = 'Automatic copy was blocked. The code is selected; use Ctrl+C or Cmd+C to copy it.';
    }
  });
  el.familySelect.addEventListener('change', () => {
    if (!state.category || state.category.type !== 'multi') return;
    resetMultiFamily(el.familySelect.value);
    updateFamilyControls();
    renderButtons();
    renderResult();
  });
  el.fromFamilySelect.addEventListener('change', () => resetElectricityFromFamily(el.fromFamilySelect.value));
  el.toFamilySelect.addEventListener('change', () => resetElectricityToFamily(el.toFamilySelect.value));
  el.cropSelect.addEventListener('change', () => {
    const value = Number(el.cropSelect.value);
    const allowed = (state.cropConfig?.options || []).map(item => Number(item.poundsPerBushel));
    if (!allowed.includes(value)) return;
    state.cropStandardLb = value;
    renderResult();
  });
  for (const [key, input] of Object.entries(el.contextInputs)) {
    input.addEventListener('input', () => {
      state.context[key] = input.value;
      state.contextEdited = true;
      el.contextNotice.textContent = 'Your context values are being used. Each required value must be greater than zero.';
      renderResult();
    });
  }
  el.amount.addEventListener('input', renderResult);
  el.from.addEventListener('click', () => openPicker('from'));
  el.to.addEventListener('click', () => openPicker('to'));
  el.swap.addEventListener('click', () => {
    if (!state.fromId || !state.toId || !canSwap()) return;
    [state.fromId, state.toId] = [state.toId, state.fromId];
    if (state.category?.type === 'electricity') [state.fromFamily, state.toFamily] = [state.toFamily, state.fromFamily];
    updateFamilyControls();
    renderButtons();
    renderResult();
  });
  el.search.addEventListener('input', () => renderOptions(el.search.value));
  el.search.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      const first = el.list.querySelector('.picker-option');
      if (first) { event.preventDefault(); first.focus(); }
    } else if (event.key === 'Enter') {
      const first = el.list.querySelector('.picker-option');
      if (first) { event.preventDefault(); pick(first.dataset.unitId); }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePicker(true);
    }
  });
  el.list.addEventListener('click', event => {
    const option = event.target.closest('.picker-option');
    if (option) pick(option.dataset.unitId);
  });
  el.list.addEventListener('keydown', event => {
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const options = Array.from(el.list.querySelectorAll('.picker-option'));
    if (!options.length) return;
    const current = options.indexOf(event.target.closest('.picker-option'));
    let next = current;
    if (event.key === 'ArrowDown') next = Math.min(options.length - 1, current + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, current - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    event.preventDefault();
    options[next].focus();
  });
  document.addEventListener('pointerdown', event => {
    if (el.menu.hidden) return;
    if (el.menu.contains(event.target) || el.from.contains(event.target) || el.to.contains(event.target)) return;
    closePicker(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !el.menu.hidden) closePicker(true);
  });
  window.addEventListener('resize', () => {
    if (!el.menu.hidden && state.anchor) positionMenu(state.anchor);
  });
  window.addEventListener('scroll', () => {
    if (!el.menu.hidden && state.anchor) positionMenu(state.anchor);
  }, true);
  init();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
})(typeof window !== 'undefined' ? window : null);
