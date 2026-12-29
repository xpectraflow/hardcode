import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = fileURLToPath(new URL("..", import.meta.url));
const defaultSample = "D:/Projects/Hardcode/runs/c992887ac4244092bb66d8cda1e1ec3f";
const sample = resolve(process.env.HARDCODE_SAMPLE_RUN ?? defaultSample);
const localPython = "D:/Projects/Hardcode/.venv/Scripts/python.exe";
const python = process.env.HARDCODE_PYTHON ?? (existsSync(localPython) ? localPython : "python");

function invoke(args, expected = 0, cwd = root) {
  const result = spawnSync(python, ["-S", ...args], { cwd, encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, expected, result.stderr || result.stdout);
  return result;
}

function workspace(t) {
  const folder = mkdtempSync(join(tmpdir(), "hardcode-release-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  assert.ok(existsSync(sample), "Set HARDCODE_SAMPLE_RUN to a completed shelf run");
  const shelf = join(folder, "shelf");
  cpSync(sample, shelf, { recursive: true });
  const zip = join(folder, "study.zip");
  return { folder, shelf, zip };
}

function readJSON(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function files(rootPath) {
  return readdirSync(rootPath, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => resolve(entry.parentPath, entry.name).slice(rootPath.length + 1))
    .sort();
}

test("packaging preserves raw evidence and the verifier works on its own", (t) => {
  const { folder, shelf, zip } = workspace(t);
  const study = join(folder, "mission");
  mkdirSync(join(study, "drawings"), { recursive: true });
  mkdirSync(join(study, "empty reports"));
  writeFileSync(join(study, "drawings", "mount drawing.svg"), "<svg/>");
  writeFileSync(join(study, "supplier-packet.json"), '{"status":"draft"}');
  writeFileSync(join(study, "notes.txt"), "Supplemental material");

  assert.match(invoke(["-m", "hardcode.release", shelf, zip, study]).stdout, /Engineering study only/);
  const standalone = join(folder, "verify_release.py");
  cpSync(join(root, "hardcode", "verify_release.py"), standalone);
  const extracted = join(folder, "fresh");
  assert.match(invoke([standalone, zip, "--extract", extracted], 0, folder).stdout, /Verified/);
  assert.ok(existsSync(join(extracted, "study", "empty reports")));

  for (const [original, archived] of [[shelf, "shelf"], [study, "study"]]) {
    const exported = join(extracted, archived);
    const originalFiles = files(original).filter((name) => name !== ".review.lock");
    assert.deepEqual(files(exported), originalFiles);
    for (const name of originalFiles) {
      assert.deepEqual(readFileSync(join(exported, name)), readFileSync(join(original, name)), name);
    }
  }

  const state = readJSON(join(shelf, "state.json"));
  const trace = readJSON(join(extracted, "trace-matrix.json"));
  const rebuild = readJSON(join(extracted, "rebuild.json"));
  assert.equal(trace.rows.length, 4 * state.attempts.length);
  const requirements = readFileSync(join(shelf, "requirements.sdoc"), "utf8");
  for (const row of trace.rows) {
    const attempt = state.attempts[row.revision - 1];
    const output = readJSON(join(extracted, row.measurement.path));
    const rawValue = row.measurement.field.split(".").reduce((value, key) => value?.[key], output);
    assert.equal(row.measurement.value, rawValue ?? null);
    assert.ok(requirements.includes(row.requirement.statement));
    assert.equal(row.step_sha256, attempt.step_sha256);
    assert.ok(existsSync(join(extracted, row.cad["plate.step"])));
    assert.ok(existsSync(join(extracted, row.inputs.plate)));
    assert.equal(row.verdict === "pass", attempt.checks[row.requirement_id]);
  }
  assert.match(rebuild.source_commit, /^[a-f0-9]{40,64}$/);
  assert.ok(rebuild.run_argv.includes("--cad"));
  assert.ok(existsSync(join(extracted, "replay-stock.json")));
  const originalZip = readFileSync(zip);
  assert.match(invoke(["-m", "hardcode.release", shelf, zip], 1).stderr, /already exists/);
  assert.deepEqual(readFileSync(zip), originalZip);
  assert.match(invoke([standalone, zip, "--extract", extracted], 1, folder).stderr, /Verification failed/);
});

test("missing shelf evidence blocks publication", (t) => {
  const { shelf, zip } = workspace(t);
  rmSync(join(shelf, "rev-1", "preview.stl"));
  assert.match(invoke(["-m", "hardcode.release", shelf, zip], 1).stderr, /missing|modified/i);
  assert.equal(existsSync(zip), false);
});

test("modified shelf evidence blocks publication", (t) => {
  const { shelf, zip } = workspace(t);
  writeFileSync(join(shelf, "rev-1", "plate.step"), "changed");
  assert.match(invoke(["-m", "hardcode.release", shelf, zip], 1).stderr, /modified shelf evidence/);
  assert.equal(existsSync(zip), false);
});

test("optional study trees cannot follow directory links", (t) => {
  const { folder, shelf, zip } = workspace(t);
  const study = join(folder, "mission");
  mkdirSync(study);
  symlinkSync(shelf, join(study, "linked"), process.platform === "win32" ? "junction" : "dir");
  assert.match(invoke(["-m", "hardcode.release", shelf, zip, study], 1).stderr, /unsafe input path/i);
  assert.equal(existsSync(zip), false);
});

test("stale run state and inconsistent events block publication", (t) => {
  const { shelf, zip } = workspace(t);
  const statePath = join(shelf, "state.json");
  const state = readFileSync(statePath);
  writeFileSync(statePath, JSON.stringify({ ...JSON.parse(state), status: "stale" }));
  assert.match(invoke(["-m", "hardcode.release", shelf, zip], 1).stderr, /stale/i);
  writeFileSync(statePath, state);
  const eventsPath = join(shelf, "events.jsonl");
  const events = readFileSync(eventsPath, "utf8").trimEnd().split(/\r?\n/);
  events.pop();
  writeFileSync(eventsPath, events.join("\n") + "\n");
  assert.match(invoke(["-m", "hardcode.release", shelf, zip], 1).stderr, /shelf events/);
  assert.equal(existsSync(zip), false);
});

test("same verdict and refreshed hash cannot hide a wrong beam result", (t) => {
  const { shelf, zip } = workspace(t);
  const path = join(shelf, "state.json");
  const state = readJSON(path);
  const name = "rev-1/analysis.json";
  const file = join(shelf,name);
  const analysis = readJSON(file);
  analysis.deflection_mm *= 1.1;
  writeFileSync(file, JSON.stringify(analysis));
  state.hashes[name] = createHash("sha256").update(readFileSync(file)).digest("hex");
  writeFileSync(path,JSON.stringify(state));
  assert.match(invoke(["-m", "hardcode.release", shelf, zip], 1).stderr, /Beam deflection_mm/);
  assert.equal(existsSync(zip),false);
});

const mutate = String.raw`
import hashlib
import json
import stat
import sys
import warnings
from zipfile import ZipFile, ZipInfo

source, destination, variant = sys.argv[1:]
with ZipFile(source) as original, ZipFile(destination, "w") as output:
    manifest = json.loads(original.read("manifest.json"))
    for item in original.infolist():
        name = item.filename
        if name == "manifest.json":
            continue
        data = original.read(item)
        if variant == "missing-drawing" and name == "study/drawing.svg":
            continue
        if variant == "changed-step" and name == "shelf/rev-1/plate.step":
            data += b"changed"
        if variant == "forged-trace" and name == "trace-matrix.json":
            trace = json.loads(data)
            trace["rows"][0]["measurement"]["path"] = "shelf/rev-1/not-there.json"
            data = json.dumps(trace).encode()
            manifest["sha256"][name] = hashlib.sha256(data).hexdigest()
        output.writestr(item, data)
    output.writestr("manifest.json", json.dumps(manifest))
    if variant == "path":
        output.writestr("study/../../escape.txt", "escape")
    if variant == "backslash":
        item = ZipInfo("placeholder")
        item.filename = r"study\..\escape.txt"
        output.writestr(item, "escape")
    if variant == "collision":
        output.writestr("study/DRAWING.svg", "collision")
    if variant == "reserved":
        output.writestr("study/AUX.txt", "device")
    if variant == "duplicate":
        warnings.simplefilter("ignore", UserWarning)
        output.writestr("study/drawing.svg", "duplicate")
    if variant == "symlink":
        link = ZipInfo("study/link")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        output.writestr(link, "../../escape.txt")
`;

test("independent verifier rejects mutations before creating an extraction folder", (t) => {
  const { folder, shelf, zip } = workspace(t);
  const study = join(folder, "mission");
  mkdirSync(study);
  writeFileSync(join(study, "drawing.svg"), "<svg/>");
  invoke(["-m", "hardcode.release", shelf, zip, study]);
  const standalone = join(folder, "verify_release.py");
  cpSync(join(root, "hardcode", "verify_release.py"), standalone);
  const expectedErrors = {
    "missing-drawing": /entries differ from manifest/,
    "changed-step": /checksum mismatch/i,
    "forged-trace": /trace matrix disagrees/i,
    path: /unsafe path/i,
    backslash: /unsafe (path|zip member)/i,
    collision: /colliding path/i,
    reserved: /unsafe path/i,
    duplicate: /duplicate zip member/i,
    symlink: /unsupported zip member/i,
  };
  for (const [variant, message] of Object.entries(expectedErrors)) {
    const altered = join(folder, variant + ".zip");
    const extracted = join(folder, variant);
    invoke(["-c", mutate, zip, altered, variant], 0, folder);
    assert.match(invoke([standalone, altered, "--extract", extracted], 1, folder).stderr, message, variant);
    assert.equal(existsSync(extracted), false, variant);
  }
  assert.equal(existsSync(join(folder, "escape.txt")), false);
});
