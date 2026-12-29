import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const assemblyRoot = resolve(process.env.FACTORY_ASSEMBLY_ROOT || root);
const python = process.env.FACTORY_PYTHON || process.env.ASSEMBLY_PYTHON || 'python';
const evidenceRoot = process.env.FACTORY_EVIDENCE_DIR;
let scratch;
let reference;
let fixture;

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

function invoke(module, cwd, ...args) {
  const result = spawnSync(python, ['-B', '-m', module, ...args], {
    cwd, encoding: 'utf8', timeout: 330_000,
  });
  assert.ifError(result.error);
  return result;
}

function assembly(name, specPath) {
  const output = join(scratch, name);
  const result = invoke('hardcode.assembly', assemblyRoot, specPath, output);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(json(join(output, 'report.json')).status, 'pass');
  return output;
}

function factory(input, name, city, expectedExit) {
  const output = join(scratch, name);
  const result = invoke('hardcode.factory', root, input, output, '--city', city);
  assert.equal(result.status, expectedExit, result.stderr || result.stdout);
  const report = json(join(output, 'report.json'));
  assert.deepEqual(JSON.parse(result.stdout), report);
  return { report, output };
}

function rehash(input, relativePath) {
  const path = join(input, 'report.json');
  const report = json(path);
  report.artifacts[relativePath] = hash(join(input, relativePath));
  writeFileSync(path, JSON.stringify(report));
}

before(() => {
  scratch = mkdtempSync(join(resolve(evidenceRoot || tmpdir()), 'hardcode-factory-'));
  const specPath = join(assemblyRoot, 'examples', 'assembly', 'fixture.json');
  fixture = json(specPath);
  reference = assembly('assembly-reference', specPath);
});

after(() => {
  if (evidenceRoot && scratch) {
    console.log(`Evidence in ${scratch}`);
  } else if (scratch) {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('shortlists Bengaluru from published machine dimensions and labels the RFQ UNSENT', () => {
  const { report, output } = factory(reference, 'bengaluru', 'Bengaluru', 0);
  const packetRoot = join(output, 'supplier-packet');
  const packet = json(join(output, report.packet));
  assert.equal(report.status, 'shortlisted');
  assert.equal(packet.supplier_status, 'public shortlist');
  assert.equal(packet.assembly_report_sha256, hash(join(reference, 'report.json')));
  assert.deepEqual(packet.destination, { city: 'Bengaluru', country: 'India' });
  assert.equal(packet.supplier.source_url, 'https://alphaprecisioninc.co.in/about.html');
  assert.ok(Number.isFinite(Date.parse(packet.supplier.retrieved_at)));
  assert.equal(packet.quote_assumptions.material_grade, '6061-T6 plate');
  assert.equal(packet.quote_assumptions.bore_diameter_and_xy_plus_minus_mm, 0.05);
  for (const row of packet.parts.filter(({ decision }) => decision === 'make')) {
    assert.equal(row.status, 'shortlisted');
    assert.equal(row.checks.machine_envelope.status, 'pass');
    assert.equal(row.checks.published_tolerance.status, 'unknown');
    assert.equal(row.checks.material_grade_and_stock.status, 'unknown');
    for (const path of [row.drawing, row.step]) {
      assert.equal(hash(join(packetRoot, path)), hash(join(reference, path)));
      assert.equal(packet.attachment_sha256[path], hash(join(reference, path)));
    }
  }
  assert.equal(packet.parts.find(({ part_id }) => part_id === 'sensor').status, 'buy');
  assert.equal(existsSync(join(packetRoot, 'parts/sensor.step')), false);
  for (const [path, digest] of Object.entries(report.artifacts)) {
    assert.equal(hash(join(output, path)), digest);
  }
  const rfq = readFileSync(join(output, report.rfq), 'utf8');
  assert.equal(packet.rfq.status, 'UNSENT');
  assert.match(rfq, /^# UNSENT/);
  assert.match(rfq, /frame, quantity 1/);
  assert.match(rfq, /mount, quantity 1/);
  assert.doesNotMatch(rfq, /sensor/);
});

test('records Delhi machine evidence and order quantity gaps for the same BOM', () => {
  const { report, output } = factory(reference, 'delhi', 'Delhi', 1);
  const packet = json(join(output, report.packet));
  assert.equal(report.status, 'gaps');
  assert.equal(packet.supplier.source_url, 'https://www.vimalengineeringworks.com/cnc-machining-services.html');
  assert.equal(packet.supplier_status, 'rejected');
  assert.equal(packet.rfq, null);
  for (const row of packet.parts.filter(({ decision }) => decision === 'make')) {
    assert.equal(row.status, 'rejected');
    assert.equal(row.checks.machine_envelope.status, 'unknown');
    assert.deepEqual(row.checks.quantity, {
      status: 'fail', requested_order_quantity: 2, published_minimum_order_quantity: 200,
    });
    assert.equal(row.checks.published_tolerance.status, 'pass');
    assert.equal(row.checks.material_grade_and_stock.status, 'unknown');
  }
});

test('rejects a verified assembly that exceeds every published Bengaluru machine envelope', () => {
  const large = structuredClone(fixture);
  large.frame_mm[0] = 1001;
  const specPath = join(scratch, 'oversized.json');
  writeFileSync(specPath, JSON.stringify(large));
  const input = assembly('assembly-oversized', specPath);
  const { report, output } = factory(input, 'oversized', 'Bengaluru', 1);
  const packet = json(join(output, report.packet));
  const frame = packet.parts.find(({ part_id }) => part_id === 'frame');
  assert.deepEqual(frame.nominal_xyz_mm, [1001, 90, 8]);
  assert.equal(frame.status, 'rejected');
  assert.equal(frame.checks.machine_envelope.status, 'fail');
  assert.ok(frame.checks.machine_envelope.machines.every((machine) =>
    machine.orientations.every((orientation) => orientation.fits === false)));
  assert.equal(packet.supplier_status, 'rejected');
  assert.equal(packet.rfq, null);
});

test('records a missing drawing, protects the failed attempt, and allows a fresh retry', () => {
  const input = join(scratch, 'missing-drawing');
  const missing = 'drawings/frame.svg';
  cpSync(reference, input, { recursive: true });
  rmSync(join(input, missing));
  const { report, output } = factory(input, 'missing-attempt', 'Bengaluru', 1);
  assert.equal(report.status, 'gaps');
  assert.ok(report.gaps.some(({ path }) => path === missing));
  assert.deepEqual(readdirSync(output), ['report.json']);
  const original = hash(join(output, 'report.json'));

  cpSync(join(reference, missing), join(input, missing));
  const duplicate = invoke('hardcode.factory', root, input, output, '--city', 'Bengaluru');
  assert.equal(duplicate.status, 2, duplicate.stderr || duplicate.stdout);
  assert.equal(hash(join(output, 'report.json')), original);
  const corrected = factory(input, 'fresh-retry', 'Bengaluru', 0);
  assert.equal(corrected.report.status, 'shortlisted');
  assert.equal(hash(join(output, 'report.json')), original);
});

test('rejects a modified export and a rehashed drawing with inconsistent callouts', () => {
  const input = join(scratch, 'changed-export');
  cpSync(reference, input, { recursive: true });
  writeFileSync(join(input, 'parts/mount.step'), 'modified');
  const changed = factory(input, 'modified-attempt', 'Bengaluru', 1);
  assert.match(changed.report.gaps.find(({ path }) => path === 'parts/mount.step').reason, /SHA-256/);

  cpSync(join(reference, 'parts/mount.step'), join(input, 'parts/mount.step'));
  const drawing = 'drawings/mount.svg';
  const path = join(input, drawing);
  const invalid = readFileSync(path, 'utf8').replace('Thickness 5 mm', 'Thickness 9 mm');
  writeFileSync(path, invalid);
  rehash(input, drawing);
  const rehashed = factory(input, 'rehashed-attempt', 'Bengaluru', 1);
  assert.match(rehashed.report.gaps.find(({ path }) => path === drawing).reason, /callouts/);
  assert.deepEqual(readdirSync(rehashed.output), ['report.json']);
});

test('rejects a rehashed BOM that disagrees with the approved make/buy list', () => {
  const input = join(scratch, 'changed-bom');
  cpSync(reference, input, { recursive: true });
  const path = join(input, 'bom.json');
  const bom = json(path);
  bom.find(({ part_id }) => part_id === 'mount').decision = 'buy';
  writeFileSync(path, JSON.stringify(bom));
  rehash(input, 'bom.json');
  const changed = factory(input, 'bom-attempt', 'Delhi', 1);
  assert.match(changed.report.gaps[0].reason, /BOM must agree/);
  assert.deepEqual(readdirSync(changed.output), ['report.json']);
});

test('a passing label cannot override a contradictory BOM finding', () => {
  const copy = join(scratch, 'contradiction');
  cpSync(reference, copy, {recursive:true});
  const path = join(copy,'report.json');
  const report = json(path);
  report.checks.bom.quantity_mismatches.frame = {expected:1, actual:2};
  writeFileSync(path, JSON.stringify(report));
  const {output} = factory(copy, 'rejected-bom', 'Bengaluru', 1);
  assert.equal(existsSync(join(output,'supplier-packet')), false);
});

test('rejects rehashed geometry changes even when dimension text stays correct', () => {
  const input = join(scratch, 'wrong-geometry');
  cpSync(reference, input, { recursive: true });
  const drawing = 'drawings/frame.svg';
  const original = readFileSync(join(input, drawing), 'utf8');
  for (const field of ['r', 'cx', 'cy', 'x']) {
    const changed = original.replace(new RegExp(' ' + field + '="[^"]+"'), ' ' + field + '="9"');
    assert.notEqual(changed, original);
    writeFileSync(join(input, drawing), changed);
    rehash(input, drawing);
    const result = factory(input, 'geometry-' + field, 'Bengaluru', 1);
    assert.match(result.report.gaps.find(({ path }) => path === drawing).reason, /geometry/);
    assert.deepEqual(readdirSync(result.output), ['report.json']);
  }
});
