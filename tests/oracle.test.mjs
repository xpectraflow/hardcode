import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const windowsPython = String.raw`D:\Projects\Hardcode\.venv\Scripts\python.exe`;
const python = process.env.ORACLE_PYTHON ?? (existsSync(windowsPython) ? windowsPython : 'python');
const baseline = process.env.ORACLE_SHELF_RUN ?? String.raw`D:\Projects\Hardcode\runs\c992887ac4244092bb66d8cda1e1ec3f`;
const repo = new URL('../', import.meta.url);

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const writeJson = (path, data) => writeFile(path, JSON.stringify(data));

function oracle(...args) {
  const result = spawnSync(python, ['-m', 'hardcode.oracle', ...args], {
    cwd: repo, encoding: 'utf8', timeout: 15_000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function accepted(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

function rejected(result, reason) {
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, reason);
  assert.doesNotMatch(result.stderr, /Traceback/);
}

async function testDirectory(t) {
  const folder = await mkdtemp(join(tmpdir(), 'hardcode-oracle-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

async function candidate(t) {
  const folder = await testDirectory(t);
  const step = 'ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n';
  await writeFile(join(folder, 'plate.step'), step);
  return {
    folder,
    path: join(folder, 'case.json'),
    data: {
      parts: [{ id: 'plate', mass_g: 1250 }, { id: 'payload', mass_g: 250 }],
      requiredIds: ['payload', 'plate'],
      phases: [{ id: 'start', seconds: 90, watts: 120 }, { id: 'hold', seconds: 180, watts: 40 }],
      capacityWh: 5,
      stepSha256: sha256(step),
      massKg: 1.5,
      energyWh: 5,
      passed: true,
    },
  };
}

test('case CLI independently verifies mass and energy at the inclusive capacity boundary', async (t) => {
  const { folder, path, data } = await candidate(t);
  await writeJson(path, data);
  assert.deepEqual(accepted(oracle(folder)), {
    massKg: '1.5', energyWh: '5', passed: true, stepSha256: data.stepSha256,
  });

  // This difference is smaller than the numeric report tolerance and must still fail the gate.
  const lowerCapacity = JSON.stringify(data).replace('"capacityWh":5', '"capacityWh":4.999999999999999999');
  await writeFile(path, lowerCapacity);
  rejected(oracle(folder), /passed mismatch/);
  await writeFile(path, lowerCapacity.replace('"passed":true', '"passed":false'));
  assert.equal(accepted(oracle(folder)).passed, false);
});

test('case CLI rejects inconsistent evidence', async (t) => {
  const cases = [
    ['grams reported as kilograms', (c) => { c.massKg = 1500; }, /massKg mismatch/],
    ['kilograms put in a gram field', (c) => { c.parts[0].mass_g = 1.25; }, /massKg mismatch/],
    ['unit field replaced', (c) => { c.parts[0] = { id: 'plate', mass_kg: 1.25 }; }, /part in grams/],
    ['double counted energy', (c) => { c.energyWh = 10; }, /energyWh mismatch/],
    ['missing required part', (c) => { c.parts.pop(); c.massKg = 1.25; }, /missing.*payload/],
    ['missing part mass', (c) => { delete c.parts[0].mass_g; }, /mass_g/],
    ['extra part', (c) => { c.parts.push({ id: 'extra', mass_g: 30 }); }, /extra.*extra/],
    ['duplicate part ID', (c) => { c.parts[1].id = 'plate'; }, /duplicate ID in parts/],
    ['duplicate required ID', (c) => { c.requiredIds.push('plate'); }, /duplicate ID in requiredIds/],
    ['duplicate phase ID', (c) => { c.phases[1].id = 'start'; }, /duplicate ID in phases/],
    ['blank ID', (c) => { c.phases[0].id = ' '; }, /nonempty string/],
    ['zero seconds', (c) => { c.phases[0].seconds = 0; }, /seconds.*positive/],
    ['negative watts', (c) => { c.phases[0].watts = -120; }, /watts.*positive/],
    ['quoted numeric value', (c) => { c.capacityWh = '5'; }, /capacityWh.*JSON number/],
    ['boolean number', (c) => { c.parts[0].mass_g = true; }, /mass_g.*JSON number/],
    ['integer verdict', (c) => { c.passed = 1; }, /passed mismatch/],
    ['stale STEP digest', (c) => { c.stepSha256 = '0'.repeat(64); }, /plate.step SHA-256/],
  ];
  for (const [name, mutate, reason] of cases) {
    await t.test(name, async (subtest) => {
      const { folder, path, data } = await candidate(subtest);
      mutate(data);
      await writeJson(path, data);
      rejected(oracle(folder), reason);
    });
  }
});

test('case CLI rejects nonfinite numbers and duplicate JSON keys', async (t) => {
  const { folder, path, data } = await candidate(t);
  const source = JSON.stringify(data);
  for (const value of ['NaN', 'Infinity', '-Infinity']) {
    await writeFile(path, source.replace('"capacityWh":5', `"capacityWh":${value}`));
    rejected(oracle(folder), /non-finite JSON number/);
  }
  await writeFile(path, source.replace('"capacityWh":5', '"capacityWh":4,"capacityWh":5'));
  rejected(oracle(folder), /duplicate JSON key/);
});

test('CLI returns a usage error for an unexpected second argument', () => {
  const result = oracle('case', 'unexpected');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /expected shelf <run>/);
});

async function shelfCopy(t) {
  const folder = await testDirectory(t);
  const run = join(folder, 'run');
  await cp(baseline, run, { recursive: true });
  return run;
}

async function writeEvidence(run, state, relativePath, bytes) {
  const key = Object.keys(state.hashes).find((key) => key.replaceAll('\\', '/') === relativePath);
  assert.ok(key, `missing manifest key for ${relativePath}`);
  state.hashes[key] = sha256(bytes);
  await writeFile(join(run, relativePath), bytes);
}

async function rebindStep(run, state, revision, step) {
  const folder = `rev-${revision}`;
  const digest = sha256(step);
  state.attempts[revision - 1].step_sha256 = digest;
  await writeEvidence(run, state, `${folder}/plate.step`, step);
  for (const file of ['analysis.json', 'bom.json', 'geometry.json']) {
    const path = `${folder}/${file}`;
    const record = await readJson(join(run, path));
    record.step_sha256 = digest;
    await writeEvidence(run, state, path, JSON.stringify(record));
  }
}

test('shelf CLI independently verifies the historical run and rejects mutations', {
  skip: !process.env.ORACLE_SHELF_RUN && !existsSync(baseline) && 'historical shelf run unavailable',
}, async (t) => {
  await t.test('baseline checks reproduce all four attempts', async (subtest) => {
    const result = accepted(oracle('shelf', await shelfCopy(subtest)));
    assert.equal(result.status, 'awaiting_review');
    assert.equal(result.passed, true);
    assert.deepEqual(result.attempts.map(({ checks }) => Object.keys(checks).filter((key) => !checks[key])), [
      ['SHELF-DEFLECTION'], ['SHELF-DEFLECTION'], ['SHELF-STOCK'], [],
    ]);
    assert.equal(result.attempts[3].stress_mpa, '9');
    assert.ok(result.attempts[3].deflection_mm.startsWith('0.78260869565217'));
  });

  await t.test('stale STEP from another revision fails its digest', async (subtest) => {
    const run = await shelfCopy(subtest);
    await cp(join(run, 'rev-3', 'plate.step'), join(run, 'rev-4', 'plate.step'));
    rejected(oracle('shelf', run), /rev-4.*stale plate.step SHA-256/);
  });

  await t.test('permuted STEP revisions fail even when every digest is updated', async (subtest) => {
    const run = await shelfCopy(subtest);
    const path = join(run, 'state.json');
    const state = await readJson(path);
    const first = await readFile(join(run, 'rev-3', 'plate.step'));
    const second = await readFile(join(run, 'rev-4', 'plate.step'));
    await rebindStep(run, state, 3, second);
    await rebindStep(run, state, 4, first);
    await writeJson(path, state);
    rejected(oracle('shelf', run), /rev-3.*STEP extents.*do not match plate/);
  });

  await t.test('permuted geometric axes fail with fresh digests and the same total volume', async (subtest) => {
    const run = await shelfCopy(subtest);
    const path = join(run, 'state.json');
    const state = await readJson(path);
    const step = await readFile(join(run, 'rev-4', 'plate.step'), 'ascii');
    const swapped = step.replace(/((?:CARTESIAN_POINT|DIRECTION)\('',\()([^,]+),([^,]+),([^)]+)\)\)/g,
      '$1$3,$2,$4))');
    assert.notEqual(swapped, step);
    await rebindStep(run, state, 4, swapped);
    await writeJson(path, state);
    rejected(oracle('shelf', run), /rev-4.*STEP extents.*do not match plate/);
  });

  const numericMutations = [
    ['passing summary with failing raw beam output', 'analysis.json',
      (record) => { record.deflection_mm = 12; }, /analysis deflection_mm mismatch/],
    ['passing summary with zero available stock', 'bom.json',
      (record) => { record.stock.available = 0; }, /SHELF-STOCK mismatch/],
    ['passing summary with an over-budget price', 'bom.json',
      (record) => { record.stock.price_usd = 26; }, /SHELF-PRICE mismatch/],
    ['inconsistent geometry report', 'geometry.json',
      (record) => { record.volume_mm3 = 600_000; }, /geometry volume_mm3 mismatch/],
    ['inconsistent inspection report', 'inspection.json',
      (record) => { record.extents_mm.reverse(); }, /inspection extents_mm\[0\] mismatch/],
  ];
  for (const [name, file, mutate, reason] of numericMutations) {
    await t.test(name, async (subtest) => {
      const run = await shelfCopy(subtest);
      const path = join(run, 'state.json');
      const state = await readJson(path);
      const filePath = `rev-4/${file}`;
      const record = await readJson(join(run, filePath));
      mutate(record);
      await writeEvidence(run, state, filePath, JSON.stringify(record));
      await writeJson(path, state);
      rejected(oracle('shelf', run), reason);
    });
  }
});
