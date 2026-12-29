import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = join(root, 'examples', 'physics', 'coupon.json');
const projectPython = 'D:/Projects/Hardcode/.venv/Scripts/python.exe';
const python = process.env.HARDCODE_PYTHON ??
  (existsSync(projectPython) ? projectPython : process.platform === 'win32' ? 'python' : 'python3');

function run(casePath, output, expectedExit, pythonOptions = []) {
  const child = spawnSync(python, [...pythonOptions, '-m', 'hardcode.physics', casePath, output], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, expectedExit, child.stderr);
  return child;
}

function scratch(t) {
  const directory = mkdtempSync(join(tmpdir(), 'hardcode-physics-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function read(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function near(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);
}

test('CLI reproduces independent coupon and mission benchmarks with refinement evidence', (t) => {
  const output = join(scratch(t), 'pass');
  run(fixture, output, 0);
  const result = read(join(output, 'result.json'));
  assert.equal(result.status, 'pass');
  assert.equal(result.tools.structuralSolver, 'scipy.sparse.linalg.spsolve');
  const deck = read(join(output, 'solver-input.json'));
  assert.deepEqual(deck.fixedDofs, [0, 1]);
  assert.deepEqual(deck.timeStepSeconds, [25, 12.5, 6.25]);
  assert.deepEqual(readFileSync(join(output, 'case.json')), readFileSync(fixture));
  for (const name of ['case.json', 'solver-input.json', 'structural-raw.json', 'mission-raw.json']) {
    const digest = createHash('sha256').update(readFileSync(join(output, name))).digest('hex');
    assert.equal(result.artifacts[name].sha256, digest);
  }

  const structure = read(join(output, 'structural-raw.json'));
  const meshes = structure.meshes;
  assert.deepEqual(meshes.map(mesh => mesh.elements), [4, 8, 16, 32]);
  for (const [index, mesh] of meshes.entries()) {
    assert.equal(mesh.nodesM.length, mesh.elements + 1);
    assert.equal(mesh.elementDofs.length, mesh.elements);
    assert.deepEqual(mesh.displacement.slice(0, 2), [0, 0]);
    near(mesh.rootReactionN, -8, 0.000008);
    near(mesh.rootReactionNm, -0.8, 0.0000008);
    near(mesh.tipDeflectionM, 0.0002576489533011273, 1e-10);
    if (index > 0) {
      assert.ok(mesh.benchmarkRelativeError.rootStressPa <
        meshes[index - 1].benchmarkRelativeError.rootStressPa);
    }
  }
  const finest = meshes.at(-1);
  near(finest.rootStressPa, 5_333_333.333333333, 5334);
  assert.equal(result.rootStressPa, finest.rootStressPa);

  const mission = read(join(output, 'mission-raw.json'));
  const expectedWh = [22920, 31496.25, 17377.5, 0].map(joules => joules / 3600);
  const totalWh = 71793.75 / 3600;
  assert.deepEqual(mission.timeSteps.map(level => level.maxStepSeconds), [25, 12.5, 6.25]);
  for (const level of mission.timeSteps) {
    near(level.energyWh, totalWh, 1e-10);
    for (const [index, phase] of level.phases.entries()) {
      const edges = phase.edgesSecondsFromPhaseStart;
      assert.equal(edges[0], 0);
      assert.equal(edges.at(-1), deck.phases[index].seconds);
      assert.equal(phase.intervalEnergyWh.length, edges.length - 1);
      assert.ok(edges.slice(1).every((end, i) => end > edges[i] && end - edges[i] <= level.maxStepSeconds));
      near(phase.energyWh, expectedWh[index], 1e-10);
    }
  }
  near(result.energyWh, totalWh, 1e-10);
});

test('failed numerical check preserves raw evidence and corrected case retries in a new directory', (t) => {
  const directory = scratch(t);
  const failedOutput = join(directory, 'failed');
  const failedCase = join(directory, 'case.json');
  writeFileSync(failedCase, JSON.stringify({ ...read(fixture), meshElements: [1, 2, 4] }));
  run(failedCase, failedOutput, 1);
  const marker = join(failedOutput, 'result.json');
  const failedBytes = readFileSync(marker);
  const failed = read(marker);
  assert.equal(failed.status, 'fail');
  assert.equal(failed.stage, 'complete');
  assert.equal(failed.checks.structure.finestMesh.rootStressPaRefinementRelative.status, 'fail');
  assert.ok(existsSync(join(failedOutput, 'structural-raw.json')));
  assert.ok(existsSync(join(failedOutput, 'mission-raw.json')));
  run(fixture, failedOutput, 2);
  assert.deepEqual(readFileSync(marker), failedBytes);
  const retry = join(directory, 'retry');
  run(fixture, retry, 0);
  assert.equal(read(join(retry, 'result.json')).status, 'pass');
});

test('unsupported boundaries and unavailable solver both block the numerical claim', (t) => {
  const directory = scratch(t);
  const input = read(fixture);
  input.coupon.support = 'free-free';
  const invalidCase = join(directory, 'invalid.json');
  writeFileSync(invalidCase, JSON.stringify(input));
  const invalidOutput = join(directory, 'invalid');
  assert.match(run(invalidCase, invalidOutput, 2).stderr, /clamped-free/);
  assert.equal(read(join(invalidOutput, 'result.json')).stage, 'input');
  assert.ok(!existsSync(join(invalidOutput, 'structural-raw.json')));

  // The -S option excludes the environment's numerical dependencies.
  const missingSolver = join(directory, 'missing');
  assert.match(run(fixture, missingSolver, 2, ['-S']).stderr, /ModuleNotFoundError/);
  const failure = read(join(missingSolver, 'result.json'));
  assert.equal(failure.status, 'error');
  assert.equal(failure.stage, 'solver');
  assert.ok(existsSync(join(missingSolver, 'solver-input.json')));
  assert.ok(!existsSync(join(missingSolver, 'structural-raw.json')));
});
