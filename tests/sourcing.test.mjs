import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareCities, importManufacturerData, validateOffer } from '../src/sourcing.ts';

const cli = fileURLToPath(new URL('../src/sourcing.ts', import.meta.url));
const path = name => fileURLToPath(new URL(`../examples/sourcing/${name}.json`, import.meta.url));
const read = name => JSON.parse(readFileSync(path(name), 'utf8'));
const catalog = read('manufacturer-snapshot');
const request = read('fixture-request');
const fixtures = read('fixture-offers');
const [piDelhi, arducamDelhi, piBengaluru, arducamBengaluru] = fixtures.offers;

function run(command, ...paths) {
  const result = spawnSync(process.execPath, [cli, command, ...paths], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return { code: result.status, error: result.stderr, output: result.stdout ? JSON.parse(result.stdout) : null };
}

function inputs(context) {
  const directory = mkdtempSync(join(tmpdir(), 'hardcode-sourcing-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return (name, input) => {
    const file = join(directory, `${name}.json`);
    writeFileSync(file, JSON.stringify(input));
    return file;
  };
}

test('imports the two evidenced manufacturer parts in native Node', () => {
  const result = run('import', path('manufacturer-snapshot'));
  assert.equal(result.code, 0, result.error);
  assert.deepEqual(result.output, importManufacturerData(catalog));
  const [pi, arducam] = result.output.parts;
  assert.equal(pi.mpn, 'SC0874');
  assert.equal(pi.massG.value, 4);
  assert.equal(pi.dataInterface.value, 'MIPI CSI-2');
  assert.equal(pi.maxPowerW.value, null);
  assert.equal(arducam.mpn, 'B031102');
  assert.equal(arducam.massG.value, 13);
  assert.equal(arducam.maxPowerW.value, 1.1);
  assert.match(arducam.maxPowerW.evidence.url, /^https:\/\/www\.arducam\.com\//);
});

test('rejects invented catalog IDs, missing evidence and nonmanufacturer provenance', context => {
  const write = inputs(context);
  const mutations = [
    [parts => { parts[0].id = 'invented:123'; }, /unknown part ID/],
    [parts => { delete parts[0].massG.evidence; }, /massG.evidence/],
    [parts => { parts[0].massG.evidence.url = 'https://www.raspberrypi.com.example.org/'; }, /primary manufacturer/],
  ];
  for (const [mutate, error] of mutations) {
    const draft = structuredClone(catalog);
    mutate(draft.parts);
    const result = run('import', write('catalog', draft));
    assert.equal(result.code, 2);
    assert.match(result.error, error);
  }
});

test('rejects invalid offers through the CLI', async context => {
  const write = inputs(context);
  const cases = [
    ['invented part', { ...piDelhi, partId: 'invented:123' }, request, 'unknown-part'],
    ['incompatible data interface', piDelhi, { ...request, requirements: { ...request.requirements, dataInterface: 'USB' } }, 'incompatible'],
    ['incompatible mass', arducamDelhi, { ...request, requirements: { ...request.requirements, maxMassG: 12 } }, 'incompatible'],
    ['expired at evaluation instant', { ...piDelhi, expiresAt: request.asOf }, request, 'expired'],
    ['out of stock', { ...piDelhi, stock: 0 }, request, 'out-of-stock'],
    ['insufficient stock', { ...piDelhi, stock: 1 }, request, 'out-of-stock'],
    ['wrong PIN', { ...piDelhi, shipTo: { city: 'Delhi', pin: '110002' } }, request, 'destination-mismatch'],
    ['different quantity', { ...piDelhi, quotedQuantity: 1 }, request, 'quantity-mismatch'],
    ['late delivery', { ...piDelhi, leadTimeDays: 10 }, request, 'late-delivery'],
    ['fixture in live validation', piDelhi, { ...request, mode: 'live' }, 'mode-mismatch'],
  ];
  for (const [name, offer, comparedRequest, code] of cases) {
    await context.test(name, () => {
      const result = run('validate', path('manufacturer-snapshot'), write('offer', offer), write('request', comparedRequest));
      assert.equal(result.code, 1, result.error);
      assert.equal(result.output.status, 'rejected');
      assert.ok(result.output.issues.some(issue => issue.code === code));
    });
  }
  const missingEvidence = run('validate', path('manufacturer-snapshot'), write('offer', { ...piDelhi, evidence: null }), path('fixture-request'));
  assert.equal(missingEvidence.code, 2);
  assert.match(missingEvidence.error, /offer.evidence/);
});

test('unknown technical or commercial data blocks eligibility', context => {
  const write = inputs(context);
  const powerBudget = { ...request, requirements: { ...request.requirements, maxPowerW: 1.2 } };
  const unknownPower = run('validate', path('manufacturer-snapshot'), write('offer', piDelhi), write('request', powerBudget));
  assert.equal(unknownPower.code, 1);
  assert.equal(unknownPower.output.status, 'unknown');
  assert.equal(unknownPower.output.issues[0].code, 'missing-specification');
  const knownPower = run('validate', path('manufacturer-snapshot'), write('offer', arducamDelhi), write('request', powerBudget));
  assert.equal(knownPower.code, 0, knownPower.error);
  assert.deepEqual(knownPower.output, validateOffer(catalog, arducamDelhi, powerBudget));

  const unknownShipping = { ...piDelhi, freightMinor: null, shipsToDestination: null, leadTimeDays: null };
  const result = run('validate', path('manufacturer-snapshot'), write('offer', unknownShipping), path('fixture-request'));
  assert.equal(result.code, 1);
  assert.equal(result.output.status, 'unknown');
  assert.equal(result.output.landedCostMinor, null);
  assert.deepEqual(result.output.issues.map(issue => issue.code), ['unknown-shipping', 'unknown-lead-time', 'unknown-cost']);
});

test('compares the same requirements with different shipping terms by city', () => {
  const result = run('compare', path('manufacturer-snapshot'), path('fixture-offers'), path('fixture-request'));
  assert.equal(result.code, 0, result.error);
  assert.deepEqual(result.output, compareCities(catalog, fixtures, request));
  assert.equal(result.output.mode, 'fixture');
  const [delhi, bengaluru] = result.output.cities;
  assert.deepEqual(delhi.cheapestOfferIds, [piDelhi.id]);
  assert.deepEqual(bengaluru.cheapestOfferIds, [arducamBengaluru.id]);
  assert.equal(delhi.offers[0].landedCostMinor, 716000);
  assert.equal(bengaluru.offers[1].landedCostMinor, 689400);
});

test('returns an unresolved live comparison and does not accept fixture relabelling', context => {
  const write = inputs(context);
  const live = run('compare', path('manufacturer-snapshot'), path('live-offers'), path('live-request'));
  assert.equal(live.code, 1);
  assert.equal(live.output.mode, 'live');
  assert.deepEqual(live.output.cities.map(city => city.status), ['unresolved', 'unresolved']);
  const relabelled = { ...piDelhi, mode: 'live' };
  const forged={...relabelled,evidence:{...relabelled.evidence,url:'https://supplier.example.com/test'}}
  assert.equal(run('validate',path('manufacturer-snapshot'),write('fake',forged),path('live-request')).code,2)
  const result = run('validate', path('manufacturer-snapshot'), write('offer', relabelled), path('live-request'));
  assert.equal(result.code, 2);
  assert.match(result.error, /live evidence must use a supplier URL/);
});

test('retry ranks a replacement after a failed city comparison and preserves the original record', context => {
  const write = inputs(context);
  const original = { ...fixtures, offers: [piDelhi, arducamDelhi, { ...piBengaluru, stock: 0 }] };
  const originalPath = write('original-offers', original);
  const failed = run('compare', path('manufacturer-snapshot'), originalPath, path('fixture-request'));
  assert.equal(failed.code, 1);
  assert.deepEqual(failed.output.cities.map(city => city.status), ['eligible', 'unresolved']);
  const retry = { ...original, offers: [...original.offers, arducamBengaluru] };
  const result = run('compare', path('manufacturer-snapshot'), write('retry-offers', retry), path('fixture-request'));
  assert.equal(result.code, 0, result.error);
  assert.deepEqual(result.output.cities[0], failed.output.cities[0]);
  assert.deepEqual(result.output.cities[1].cheapestOfferIds, [arducamBengaluru.id]);
  assert.equal(result.output.cities[1].offers[0].status, 'rejected');
  assert.deepEqual(JSON.parse(readFileSync(originalPath, 'utf8')), original);
});
