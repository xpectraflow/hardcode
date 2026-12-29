import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = JSON.parse(readFileSync(join(root, 'examples/assembly/fixture.json'), 'utf8'));
const python = process.env.ASSEMBLY_PYTHON || 'python';
const evidenceRoot = process.env.ASSEMBLY_EVIDENCE_DIR;

function scratch(t) {
  const folder = mkdtempSync(join(evidenceRoot || tmpdir(), 'hardcode-assembly-'));
  if (evidenceRoot) {
    t.diagnostic(`Evidence in ${folder}`);
  } else {
    t.after(() => rmSync(folder, { recursive: true, force: true }));
  }
  return folder;
}

function invoke(specPath, output, env = process.env) {
  const result = spawnSync(python, ['-m', 'hardcode.assembly', specPath, output], {
    cwd: root, encoding: 'utf8', timeout: 330_000, env,
  });
  assert.ifError(result.error);
  return result;
}

function attempt(folder, name, spec, expectedExit, env) {
  const specPath = join(folder, `${name}.json`);
  const output = join(folder, name);
  writeFileSync(specPath, JSON.stringify(spec));
  const result = invoke(specPath, output, env);
  assert.equal(result.status, expectedExit, result.stderr || result.stdout);
  const report = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'));
  assert.deepEqual(JSON.parse(result.stdout), report);
  return { output, report, specPath };
}

function near(actual, expected, tolerance = 1e-4) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}

test('reopens the native fixture, assembly STEP and individual STEP exports', (t) => {
  const folder = scratch(t);
  const { report, output } = attempt(folder, 'reference', fixture, 0);
  assert.equal(report.status, 'pass');
  assert.equal(report.freecad_exit_code, 0);
  assert.ok(report.freecad_version.length > 0);
  assert.deepEqual(report.tolerances, { length_mm: 1e-5, volume_mm3: 1e-4 });
  const { native, step, interference, bom, mount_alignment } = report.checks;
  assert.equal(native.part_count, 3);
  assert.equal(native.solid_count, 3);
  assert.equal(native.opening_obstruction_mm3, 0);
  assert.equal(step.solid_count, 3);
  assert.equal(interference.pairs.length, 3);
  assert.ok(interference.pairs.every((pair) => pair.volume_mm3 === 0));
  assert.equal(bom.status, 'pass');
  assert.equal(mount_alignment.aligned_bores, true);

  const holes = [[-47, -15, 4], [-47, 15, 4], [47, -15, 4], [47, 15, 4]];
  const expected = {
    frame: { bounds: [-60, -45, 0, 60, 45, 8], volume: (120 * 90 - 84 * 58 - 16 * Math.PI) * 8, holes },
    mount: { bounds: [-52, -23, 8, 52, 23, 13], volume: (104 * 46 - 16 * Math.PI) * 5, holes },
    sensor: { bounds: [-28, -16, 13, 28, 16, 37], volume: 56 * 32 * 24, holes: [] },
  };
  for (const [name, dimensions] of Object.entries(expected)) {
    assert.equal(step.parts[name].assembly_solid_indices.length, 1);
    const assemblySolid = step.solids[step.parts[name].assembly_solid_indices[0]];
    for (const shape of [native.parts[name].actual, assemblySolid, step.parts[name].part_export]) {
      assert.equal(shape.valid, true);
      assert.equal(shape.solid_count, 1);
      assert.deepEqual(shape.bounds_mm, dimensions.bounds);
      assert.deepEqual(shape.through_bores_xy_diameter_mm, dimensions.holes);
      near(shape.volume_mm3, dimensions.volume);
    }
  }

  const artifacts = [
    'assembly.FCStd', 'assembly.step', 'bom.json', 'drawings/frame.svg', 'drawings/mount.svg',
    'freecad.log', 'parts/frame.step', 'parts/mount.step', 'parts/sensor.step', 'preview.stl',
    'spec.json', 'worker-report.json',
  ];
  assert.deepEqual(Object.keys(report.artifacts), artifacts);
  for (const path of artifacts) {
    const bytes = readFileSync(join(output, path));
    assert.ok(bytes.length > 0, `${path} is empty`);
    assert.equal(report.artifacts[path], createHash('sha256').update(bytes).digest('hex'));
  }
  assert.deepEqual(JSON.parse(readFileSync(join(output, 'bom.json'), 'utf8')), fixture.bom);
  assert.match(readFileSync(join(output, 'drawings/frame.svg'), 'utf8'), /Centered opening 84 × 58 mm/);
  const mountDrawing = readFileSync(join(output, 'drawings/mount.svg'), 'utf8');
  assert.match(mountDrawing, /Thickness 5 mm/);
  assert.match(mountDrawing, /\(5, 8, Ø4\)/);

  const probeScript = join(folder, 'edit-native.py');
  writeFileSync(probeScript, `
import json
from pathlib import Path
import FreeCAD as App

doc = App.openDocument(str(Path('reference/assembly.FCStd').resolve()))
doc.Parameters.MountZ = 7
doc.Parameters.HoleDiameter = 5
doc.recompute()
Path('native-edit.json').write_text(json.dumps({
    'frame_volume': doc.frame.Shape.Volume,
    'mount_volume': doc.mount.Shape.Volume,
    'mount_top': doc.mount.Shape.BoundBox.ZMax,
    'sensor_bottom': doc.sensor.Shape.BoundBox.ZMin,
}))
App.closeDocument(doc.Name)
`);
  const probe = spawnSync(process.env.FREECAD_CMD || 'FreeCADCmd', [probeScript], {
    cwd: folder, encoding: 'utf8', timeout: 300_000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.ifError(probe.error);
  assert.equal(probe.status, 0, probe.stderr || probe.stdout);
  const edit = JSON.parse(readFileSync(join(folder, 'native-edit.json'), 'utf8'));
  assert.equal(edit.mount_top, 15);
  assert.equal(edit.sensor_bottom, 15);
  near(edit.frame_volume, (120 * 90 - 84 * 58 - 25 * Math.PI) * 8);
  near(edit.mount_volume, (104 * 46 - 25 * Math.PI) * 7);
});

test('reports displaced mount, missing part and orphan BOM row and preserves the rejected attempt', (t) => {
  const folder = scratch(t);
  const bad = structuredClone(fixture);
  bad.mount_offset_mm[0] = 4;
  bad.bom[2].part_id = 'orphan';
  const failed = attempt(folder, 'displaced', bad, 1);
  const { checks } = failed.report;
  assert.equal(failed.report.status, 'fail');
  assert.equal(checks.native.status, 'pass');
  assert.equal(checks.step.status, 'pass');
  assert.equal(checks.interference.status, 'pass');
  assert.equal(checks.mount_alignment.status, 'fail');
  assert.equal(checks.mount_alignment.aligned_bores, false);
  assert.equal(checks.mount_alignment.seating_gap_mm, 0);
  assert.deepEqual(checks.mount_alignment.mount_bores_mm[0], [-43, -15, 4]);
  assert.equal(checks.bom.status, 'fail');
  assert.deepEqual(checks.bom.quantity_mismatches, { sensor: { expected: 1, actual: 0 } });
  assert.deepEqual(checks.bom.orphan_rows, [2]);

  const prior = readFileSync(join(failed.output, 'report.json'));
  assert.equal(invoke(failed.specPath, failed.output).status, 2);
  const retrySpec = structuredClone(fixture);
  retrySpec.mount_mm[2] = 7;
  const retry = attempt(folder, 'corrected', retrySpec, 0);
  assert.equal(retry.report.status, 'pass');
  assert.deepEqual(retry.report.checks.native.parts.mount.actual.bounds_mm, [-52, -23, 8, 52, 23, 15]);
  assert.deepEqual(retry.report.checks.native.parts.sensor.actual.bounds_mm, [-28, -16, 15, 28, 16, 39]);
  assert.deepEqual(readFileSync(join(failed.output, 'report.json')), prior);
});

test('detects positive-volume interference while exact contact is allowed', (t) => {
  const bad = structuredClone(fixture);
  bad.sensor_offset_mm[2] = -1;
  const { report } = attempt(scratch(t), 'collision', bad, 1);
  assert.equal(report.status, 'fail');
  assert.equal(report.checks.native.status, 'pass');
  assert.equal(report.checks.step.status, 'pass');
  assert.equal(report.checks.mount_alignment.status, 'pass');
  assert.equal(report.checks.sensor_seating.status, 'fail');
  assert.equal(report.checks.interference.status, 'fail');
  const pairs = report.checks.interference.pairs;
  assert.deepEqual(pairs[2].part_ids, ['mount', 'sensor']);
  near(pairs[2].volume_mm3, 56 * 32);
  assert.ok(pairs.slice(0, 2).every((pair) => pair.volume_mm3 === 0));
});

test('reports an unavailable worker as an execution error', (t) => {
  const folder = scratch(t);
  const { report } = attempt(folder, 'worker-error', fixture, 2, {
    ...process.env, FREECAD_CMD: join(folder, 'missing-executable'),
  });
  assert.equal(report.status, 'error');
  assert.ok(report.error);
  assert.ok(report.artifacts['freecad.log']);
});
test('no seating on a bore', (t) => {
 const {report}=attempt(scratch(t),'unsupported',{...fixture,sensor_mm:[2,2,24],sensor_offset_mm:[-47,-15,0]},1)
 assert.equal(report.checks.sensor_seating.status,'fail')
})
