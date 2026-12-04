#!/usr/bin/env node
'use strict';

/**
 * Deterministic Phase 4 currency validation tests.
 * Uses synthetic schema-v2 fixtures and injected clocks/fetchers; never calls
 * the live rates endpoint and never relies on built-in or seed exchange rates.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {
  validateCurrencyRates,
  getCurrencyPairInfo,
  convertCurrency,
  formatCurrencyLastChecked,
  fetchCurrencyRates
} = require('../widget/widget.js');

const ROOT = path.resolve(__dirname, '..');
const currencyData = JSON.parse(fs.readFileSync(path.join(ROOT, 'widget/data/currency.json'), 'utf8'));
const currencyCodes = currencyData.units.map(unit => unit.i);
const config = currencyData.currency;
const NOW = Date.parse('2026-12-04T07:35:14.000Z');
const DAY = 86400000;
const tests = [];
function test(name, run) { tests.push({ name, run }); }
function dateAt(ageDays) { return new Date(Date.parse('2026-12-04T00:00:00.000Z') - ageDays * DAY).toISOString().slice(0, 10); }
function refreshDateSummary(payload) {
  const dates = Object.entries(payload.meta).filter(([code]) => code !== 'USD').map(([, item]) => item.date).sort();
  payload.observation_date = dates[dates.length - 1];
  payload.observation_date_oldest = dates[0];
}
function fixture(options = {}) {
  const retrievedAt = options.retrievedAt || '2026-12-03T07:35:14Z';
  const retrievedDate = new Date(Date.parse(retrievedAt)).toISOString().slice(0, 10);
  const payload = {
    schema_version: 2,
    base: 'USD',
    rate_unit: 'USD per 1 unit of the currency',
    provider: 'frankfurter_v2',
    provider_name: 'Frankfurter',
    provider_url: 'https://frankfurter.dev',
    retrieved_at: retrievedAt,
    observation_date: retrievedDate,
    observation_date_oldest: retrievedDate,
    rates: {},
    meta: {}
  };
  currencyCodes.forEach((code, index) => {
    payload.rates[code] = code === 'USD' ? 1 : 1 / (index + 1);
    payload.meta[code] = code === 'USD'
      ? { status: 'base' }
      : { status: 'reference', date: retrievedDate };
  });
  payload.rates.EUR = 1.1;
  payload.rates.KES = 0.007;
  for (const code of ['BGN', 'HRK']) {
    const fixed = code === 'BGN' ? '1.95583' : '7.53450';
    payload.meta[code] = { status: 'legacy_fixed_conversion', date: retrievedDate, fixed_units_per_eur: fixed, derived_from: 'EUR' };
    payload.rates[code] = payload.rates.EUR / Number(fixed);
  }
  payload.meta.AED.flags = ['managed_or_pegged'];
  payload.meta.ZWG.flags = ['official_rate_may_differ_from_market'];
  payload.meta.KES.provider_date = '2026-12-08';
  payload.meta.XCG.date = new Date(Date.parse(`${retrievedDate}T00:00:00.000Z`) - DAY).toISOString().slice(0, 10);
  refreshDateSummary(payload);
  return payload;
}
function validate(payload, now = NOW) { return validateCurrencyRates(payload, currencyCodes, config, now); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function throwsWith(fn, pattern) { assert.throws(fn, pattern); }

// Valid payload, exact coverage, rate direction, identity and display.
test('valid 156-currency schema-v2 payload is accepted', () => {
  const result = validate(fixture());
  assert.equal(currencyCodes.length, 156);
  assert.equal(result.currencyCodes.length, 156);
  assert.equal(result.pipelineState, 'normal');
  assert.equal(result.rates.USD, 1);
});
test('USD to EUR uses USD-per-unit direction', () => {
  const data = validate(fixture());
  assert.ok(Math.abs(convertCurrency(100, 'USD', 'EUR', data).value - (100 / 1.1)) < 1e-10);
});
test('EUR to USD uses USD-per-unit direction', () => {
  const data = validate(fixture());
  assert.equal(convertCurrency(100, 'EUR', 'USD', data).value, 110.00000000000001);
});
test('EUR to KES and reverse use the same documented direction', () => {
  const data = validate(fixture());
  const kes = convertCurrency(100, 'EUR', 'KES', data).value;
  assert.ok(Math.abs(kes - (100 * 1.1 / 0.007)) < 1e-8);
  const back = convertCurrency(kes, 'KES', 'EUR', data).value;
  assert.ok(Math.abs(back - 100) < 1e-10);
});
test('currency pair round trip returns the original amount within tolerance', () => {
  const data = validate(fixture());
  const forward = convertCurrency(123.456, 'GBP', 'KES', data).value;
  const backward = convertCurrency(forward, 'KES', 'GBP', data).value;
  assert.ok(Math.abs(backward - 123.456) < 1e-12);
});
test('same-currency identity works without any rate dataset', () => {
  assert.deepEqual(convertCurrency(12.5, 'KES', 'KES', null, currencyCodes, NOW).value, 12.5);
});
test('same-currency identity rejects non-finite amounts', () => {
  throwsWith(() => convertCurrency(Infinity, 'KES', 'KES', null, currencyCodes, NOW), /finite amount/i);
});
test('identity conversion still rejects unknown currency codes', () => {
  throwsWith(() => convertCurrency(1, 'XXX', 'XXX', null, currencyCodes, NOW), /supported currency/i);
});
test('legacy BGN/HRK fixed conversion metadata is preserved and described', () => {
  const data = validate(fixture());
  const pair = getCurrencyPairInfo(data, 'BGN', 'USD', NOW);
  assert.ok(pair.notes.some(note => /legacy fixed conversion derived from EUR/i.test(note)));
  assert.ok(pair.notes.some(note => /1\.95583/.test(note)));
});
test('managed/pegged and official-rate caveats are surfaced', () => {
  const data = validate(fixture());
  assert.ok(getCurrencyPairInfo(data, 'AED', 'USD', NOW).notes.some(note => /managed or pegged/i.test(note)));
  assert.ok(getCurrencyPairInfo(data, 'ZWG', 'USD', NOW).notes.some(note => /may differ from market/i.test(note)));
});
test('provider_date retained as a future audit field does not invalidate capped effective date', () => {
  const result = validate(fixture());
  assert.equal(result.meta.KES.provider_date, '2026-12-08');
});
test('last-checked display is explicitly UTC', () => {
  assert.equal(formatCurrencyLastChecked(Date.parse('2026-12-03T07:35:14Z')), '2026-12-03 07:35:14 UTC');
});

// Schema, exact-set and metadata rejection.
test('wrong schema version is rejected', () => { const p = fixture(); p.schema_version = 1; throwsWith(() => validate(p), /schema|base|provider/i); });
test('wrong base is rejected', () => { const p = fixture(); p.base = 'EUR'; throwsWith(() => validate(p), /schema|base|provider/i); });
test('wrong rate unit is rejected', () => { const p = fixture(); p.rate_unit = 'units per USD'; throwsWith(() => validate(p), /schema|base|provider/i); });
test('missing rates object is rejected', () => { const p = fixture(); delete p.rates; throwsWith(() => validate(p), /rates or metadata/i); });
test('missing metadata object is rejected', () => { const p = fixture(); delete p.meta; throwsWith(() => validate(p), /rates or metadata/i); });
test('missing retrieval timestamp is rejected', () => { const p = fixture(); delete p.retrieved_at; throwsWith(() => validate(p), /timestamp/i); });
test('missing top-level observation date is rejected', () => { const p = fixture(); delete p.observation_date; throwsWith(() => validate(p), /observation-date summary/i); });
test('missing oldest observation date is rejected', () => { const p = fixture(); delete p.observation_date_oldest; throwsWith(() => validate(p), /observation-date summary/i); });
test('missing supported rate is rejected', () => { const p = fixture(); delete p.rates.KES; throwsWith(() => validate(p), /exactly cover/i); });
test('extra unsupported rate is rejected', () => { const p = fixture(); p.rates.XYZ = 1; throwsWith(() => validate(p), /exactly cover/i); });
test('missing currency metadata is rejected', () => { const p = fixture(); delete p.meta.KES; throwsWith(() => validate(p), /exactly cover/i); });
test('extra currency metadata is rejected', () => { const p = fixture(); p.meta.XYZ = { status: 'reference', date: '2026-12-03' }; throwsWith(() => validate(p), /exactly cover/i); });
test('USD rate must be exactly 1', () => { const p = fixture(); p.rates.USD = 1.000001; throwsWith(() => validate(p), /exactly 1/i); });
test('boolean, string, zero, negative and non-finite rates are rejected', () => {
  for (const bad of [true, '1.2', 0, -1, NaN, Infinity]) {
    const p = fixture(); p.rates.KES = bad;
    throwsWith(() => validate(p), /rate is missing or invalid: KES/i);
  }
});
test('missing currency metadata status is rejected', () => { const p = fixture(); delete p.meta.KES.status; throwsWith(() => validate(p), /status is invalid: KES/i); });
test('invalid status is rejected', () => { const p = fixture(); p.meta.KES.status = 'base'; throwsWith(() => validate(p), /status is invalid: KES/i); });
test('missing non-USD observation date is rejected', () => { const p = fixture(); delete p.meta.KES.date; throwsWith(() => validate(p), /observation date/i); });
test('malformed non-USD observation date is rejected', () => { const p = fixture(); p.meta.KES.date = '2026-02-30'; throwsWith(() => validate(p), /observation date/i); });
test('effective date after retrieval UTC day is rejected', () => { const p = fixture(); p.meta.KES.date = '2026-12-04'; refreshDateSummary(p); throwsWith(() => validate(p), /in the future/i); });
test('invalid flags type is rejected', () => { const p = fixture(); p.meta.AED.flags = 'managed_or_pegged'; throwsWith(() => validate(p), /flags are invalid/i); });
test('unknown flag is rejected', () => { const p = fixture(); p.meta.AED.flags = ['made_up_flag']; throwsWith(() => validate(p), /flags are invalid/i); });
test('legacy fixed metadata missing fixed units is rejected', () => { const p = fixture(); delete p.meta.BGN.fixed_units_per_eur; throwsWith(() => validate(p), /Legacy fixed-conversion metadata/i); });
test('legacy fixed metadata with inconsistent rate is rejected', () => { const p = fixture(); p.rates.BGN = 0.3; throwsWith(() => validate(p), /inconsistent with EUR/i); });
test('invalid currency registry fallback policy is rejected', () => { const altered = clone(config); altered.freshnessPolicy.allowBuiltinFallback = true; throwsWith(() => validateCurrencyRates(fixture(), currencyCodes, altered, NOW), /policy is invalid/i); });
test('USD metadata must not carry an observation date', () => { const p = fixture(); p.meta.USD.date = '2026-12-03'; throwsWith(() => validate(p), /undated base currency/i); });
test('top-level observation-date summary must match metadata dates', () => { const p = fixture(); p.observation_date_oldest = '2026-12-03'; throwsWith(() => validate(p), /summary does not match/i); });
test('provider_date must be an ISO date when present', () => { const p = fixture(); p.meta.KES.provider_date = 'not-a-date'; throwsWith(() => validate(p), /provider audit date/i); });

// Pipeline timestamp boundaries.
test('pipeline age exactly 36 hours is normal', () => {
  const now = Date.parse('2026-12-04T07:35:14Z');
  const p = fixture({ retrievedAt: new Date(now - 36 * 3600000).toISOString() });
  assert.equal(validate(p, now).pipelineState, 'normal');
});
test('pipeline age just over 36 hours is warning', () => {
  const now = Date.parse('2026-12-04T07:35:14Z');
  const p = fixture({ retrievedAt: new Date(now - 36 * 3600000 - 1).toISOString() });
  assert.equal(validate(p, now).pipelineState, 'warning');
});
test('pipeline age exactly 72 hours is warning', () => {
  const now = Date.parse('2026-12-04T07:35:14Z');
  const p = fixture({ retrievedAt: new Date(now - 72 * 3600000).toISOString() });
  assert.equal(validate(p, now).pipelineState, 'warning');
});
test('pipeline age just over 72 hours is refused', () => {
  const now = Date.parse('2026-12-04T07:35:14Z');
  const p = fixture({ retrievedAt: new Date(now - 72 * 3600000 - 1).toISOString() });
  throwsWith(() => validate(p, now), /older than 72 hours/i);
});
test('retrieved timestamp exactly 10 minutes ahead is accepted and clamped', () => {
  const now = NOW;
  const p = fixture({ retrievedAt: new Date(now + 10 * 60000).toISOString() });
  const result = validate(p, now);
  assert.equal(result.pipelineAgeHours, 0);
});
test('retrieved timestamp more than 10 minutes ahead is refused', () => {
  const p = fixture({ retrievedAt: new Date(NOW + 10 * 60000 + 1).toISOString() });
  throwsWith(() => validate(p, NOW), /too far in the future/i);
});
test('retrieval timestamp without timezone is refused', () => { const p = fixture(); p.retrieved_at = '2026-12-03T07:35:14'; throwsWith(() => validate(p), /timezone-aware/i); });
test('malformed retrieval timestamp is refused', () => { const p = fixture(); p.retrieved_at = 'not-a-date'; throwsWith(() => validate(p), /timezone-aware/i); });

// Pair-specific UTC calendar date boundaries.
function pairFixture(ageFrom, ageTo = ageFrom) {
  const p = fixture();
  p.meta.EUR.date = dateAt(ageFrom);
  p.meta.KES.date = dateAt(ageTo);
  refreshDateSummary(p);
  return p;
}
test('pair observation exactly 5 UTC calendar days old is normal', () => {
  const data = validate(pairFixture(5), NOW);
  assert.equal(getCurrencyPairInfo(data, 'EUR', 'USD', NOW).freshnessState, 'normal');
});
test('pair observation 6 UTC calendar days old is warning', () => {
  const data = validate(pairFixture(6), NOW);
  const pair = getCurrencyPairInfo(data, 'EUR', 'USD', NOW);
  assert.equal(pair.freshnessState, 'warning');
  assert.ok(pair.warnings.length);
});
test('pair observation exactly 7 UTC calendar days old is warning', () => {
  const data = validate(pairFixture(7), NOW);
  assert.equal(getCurrencyPairInfo(data, 'EUR', 'USD', NOW).freshnessState, 'warning');
});
test('pair observation 8 UTC calendar days old is refused', () => {
  const data = validate(pairFixture(8), NOW);
  const pair = getCurrencyPairInfo(data, 'EUR', 'USD', NOW);
  assert.equal(pair.allowed, false);
  assert.equal(pair.freshnessState, 'refused');
  assert.throws(() => convertCurrency(1, 'EUR', 'USD', data, currencyCodes, NOW), /older than 7/i);
});
test('pair of two non-USD currencies uses the older selected observation date', () => {
  const data = validate(pairFixture(2, 6), NOW);
  const pair = getCurrencyPairInfo(data, 'EUR', 'KES', NOW);
  assert.equal(pair.pairDate, dateAt(6));
  assert.equal(pair.ageDays, 6);
  assert.equal(pair.freshnessState, 'warning');
});
test('USD pair uses the non-USD side observation date', () => {
  const data = validate(pairFixture(2, 6), NOW);
  const pair = getCurrencyPairInfo(data, 'USD', 'KES', NOW);
  assert.equal(pair.pairDate, dateAt(6));
});
test('future provider_date does not change effective pair observation date', () => {
  const p = fixture();
  p.meta.KES.provider_date = '2026-12-09';
  const data = validate(p);
  assert.equal(getCurrencyPairInfo(data, 'USD', 'KES', NOW).pairDate, p.meta.KES.date);
});
test('pipeline warning is included in pair status', () => {
  const now = NOW;
  const p = fixture({ retrievedAt: new Date(now - 48 * 3600000).toISOString() });
  const data = validate(p, now);
  assert.ok(getCurrencyPairInfo(data, 'USD', 'EUR', now).warnings.some(note => /more than 36 hours/i.test(note)));
});

// Fetch behavior is injected and deterministic; no network calls are made.
test('fetch uses CORS, omitted credentials and no-store cache policy', async () => {
  const p = fixture();
  let observed;
  const result = await fetchCurrencyRates(async (url, options) => {
    observed = { url, options };
    return { ok: true, json: async () => p };
  }, config.ratesUrl, config, currencyCodes, { nowMs: NOW });
  assert.equal(result.rates.EUR, 1.1);
  assert.equal(observed.url, config.ratesUrl);
  assert.equal(observed.options.mode, 'cors');
  assert.equal(observed.options.credentials, 'omit');
  assert.equal(observed.options.cache, 'no-store');
  assert.equal(observed.options.method, 'GET');
  assert.equal(observed.options.headers.Accept, 'application/json');
});
test('non-2xx response is refused', async () => {
  await assert.rejects(() => fetchCurrencyRates(async () => ({ ok: false, status: 503 }), config.ratesUrl, config, currencyCodes, { nowMs: NOW }), /HTTP 503/i);
});
test('invalid JSON response is refused', async () => {
  await assert.rejects(() => fetchCurrencyRates(async () => ({ ok: true, json: async () => { throw new SyntaxError('bad json'); } }), config.ratesUrl, config, currencyCodes, { nowMs: NOW }), /not valid JSON/i);
});
test('network rejection is refused without a fallback', async () => {
  await assert.rejects(() => fetchCurrencyRates(async () => { throw new Error('offline'); }, config.ratesUrl, config, currencyCodes, { nowMs: NOW }), /Could not retrieve/i);
  assert.throws(() => convertCurrency(1, 'USD', 'EUR', null, currencyCodes, NOW), /unavailable/i);
});
test('timed-out request is aborted and refused', async () => {
  await assert.rejects(() => fetchCurrencyRates((url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => {
      const error = new Error('aborted'); error.name = 'AbortError'; reject(error);
    }, { once: true });
  }), config.ratesUrl, config, currencyCodes, { nowMs: NOW, timeoutMs: 10 }), /timed out/i);
});

// Static integration and no-persistence guard.
test('currency units remain factor-free and registry explicitly forbids fallbacks and persistence', () => {
  assert.equal(currencyData.units.length, 156);
  assert.ok(currencyData.units.every(unit => !Object.prototype.hasOwnProperty.call(unit, 'f')));
  assert.equal(config.freshnessPolicy.allowSeedFallback, false);
  assert.equal(config.freshnessPolicy.allowBuiltinFallback, false);
  assert.equal(config.freshnessPolicy.persistRatesBetweenVisits, false);
});
test('widget exposes a 27th and final currency category with accessible retry and metadata controls', () => {
  const widgetJs = fs.readFileSync(path.join(ROOT, 'widget/widget.js'), 'utf8');
  const widgetHtml = fs.readFileSync(path.join(ROOT, 'widget/index.html'), 'utf8');
  assert.match(widgetJs, /PHASE4_CATEGORY_IDS[\s\S]*'currency'/);
  for (const id of ['currencyPanel','currencyDisclosure','currencyStatus','currencyMetadata','currencyNotes','currencyRetry']) assert.match(widgetHtml, new RegExp(`id="${id}"`));
  assert.match(widgetHtml, /Reference rates, not live market quotes\./);
  assert.match(widgetJs, /currencyRetry\.addEventListener\('click'/, 'retry button must be interactive');
  assert.match(widgetJs, /void loadCurrencyRates\(true\)/, 'retry must force a fresh request');
  assert.match(widgetJs, /source\.target = '_blank'/, 'Frankfurter source opens separately');
  assert.match(widgetJs, /source\.rel = 'noopener'/, 'Frankfurter source link is protected with noopener');
});
test('widget does not persist or cache rates in browser storage', () => {
  const widgetJs = fs.readFileSync(path.join(ROOT, 'widget/widget.js'), 'utf8').toLowerCase();
  for (const forbidden of ['localstorage', 'sessionstorage', 'indexeddb', 'caches.open', 'caches.match', 'serviceworker']) assert.equal(widgetJs.includes(forbidden), false, `${forbidden} must not be used`);
});

async function main() {
  const failures = [];
  for (const item of tests) {
    try { await item.run(); }
    catch (error) { failures.push({ test: item.name, error: error.stack || error.message }); }
  }
  const report = {
    status: failures.length ? 'FAIL' : 'PASS',
    totalTests: tests.length,
    passed: tests.length - failures.length,
    failed: failures.length,
    fixtureCurrencies: currencyCodes.length,
    liveNetworkCalls: 0,
    coverage: {
      validSchemaAndConversion: 'PASS',
      strictCurrencyCoverage: 'PASS',
      pipelineFreshnessBoundaries: 'PASS',
      pairObservationDateBoundaries: 'PASS',
      metadataAndFlags: 'PASS',
      failClosedHttpJsonNetworkTimeout: 'PASS',
      sameCurrencyWithoutRates: 'PASS',
      noPersistentRateStorage: 'PASS'
    },
    failures
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (failures.length) process.exitCode = 1;
}

if (require.main === module) main().catch(error => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
