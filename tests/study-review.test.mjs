import { test } from "node:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { example } from "../src/studies.ts";
mkdirSync(".tools", { recursive: true });
const root = mkdtempSync(resolve(".tools/review-"));
function probe(id, patch, expected, verify) {
  test(id + " reviewer " + JSON.stringify(patch), () => {
    const data = JSON.parse(example(id));
    data.basis = "user-unverified";
    Object.assign(data.inputs, patch);
    const file = resolve(root, id + ".json");
    writeFileSync(file, JSON.stringify(data));
    const r = spawnSync(process.execPath, ["src/studies.ts", "run", file], {
      env: { ...process.env, HARDCODE_RUNS: root },
      encoding: "utf8",
      timeout: 180000,
    });
    assert.equal(r.status, expected === null ? 1 : 0, r.stderr);
    if (expected === null) {
      assert.match(r.stderr, /invalid|validation error/i);
      return;
    }
    const { result } = JSON.parse(r.stdout);
    assert.equal(result.decision, expected);
    verify?.(result.values);
  });
}
probe("A2", { port_center_z_mm: 95.99999 }, null);
probe("A3", { min_change_N: 0.0265, reference_uncertainty_N: 0 }, "no match");
probe(
  "A4",
  { length_m: 100, footprint_along_m: 40, forward_overlap: 0.9 },
  "coverage only",
  (v) => assert.equal(v.frames, 48),
);
probe(
  "A4",
  { forward_overlap: 0.9999999999, side_overlap: 0.9999999999 },
  null,
);
probe(
  "A5",
  { zero_reference: "Zero gauge only at 10 N on each specimen" },
  null,
);
const holes = {
  datum_offset_mm: 0,
  hole_diameter_mm: 0.6,
  locator_error_mm: 0,
  bushing_error_mm: 0,
  diametral_play_mm: 0,
};
probe(
  "M1",
  { ...holes, plate_width_mm: 0.9, hole_offsets_mm: [0.6] },
  "rework",
);
probe("M1", { ...holes, hole_offsets_mm: [0.5, 1.1] }, "rework");
probe("M2", { friction: 5e-324 }, null);
probe("M2", { max_open_mm: 79, insertion_gap_mm: 4.000000000000001 }, "rework");
probe("M3", { wall_mm: 1e-6 }, null);
probe(
  "M3",
  {
    tools: [
      { id: "Tiny", length_mm: 1e-20, width_mm: 1e-20, height_mm: 1e-20 },
    ],
  },
  null,
);
const { variants } = JSON.parse(example("M5")).inputs;
variants[1].width_mm = 100.1;
probe("M5", { variants, stop_travel_mm: 20.099999999999998 }, "rework");

probe("V1", { board_width_mm: 110.4, plug_reach_mm: 21.8 }, "candidate", (v) =>
  assert.equal(v.right_gap_mm, 3),
);
probe(
  "V2",
  {
    source_signals: ["Data", "Data ", "Enable"],
    destination_signals: ["Data ", "Data", "Enable"],
  },
  null,
);
probe("V3", { joint_swing_limit_deg: 15 }, "sampled");
probe(
  "V4",
  {
    required_W: 1458,
    ducts: [
      { id: "A", width_mm: 100, height_mm: 81, total_loss_K: 2 },
      { id: "B", width_mm: 80, height_mm: 60, total_loss_K: 2.5 },
    ],
  },
  "compare",
  (v) => assert.equal(v[0].air_capacity_W, 1458),
);
probe(
  "V5",
  {
    first_stop_mm: 700.3,
    pitch_mm: 25.1,
    drivers: [{ id: "A", min_mm: 770.6, max_mm: 781.6 }],
  },
  "candidate",
);
probe(
  "V5",
  { drivers: [{ id: "A", min_mm: 770, max_mm: 774 }] },
  "rework",
  (v) => assert.equal(v[0].action, "reduce scatter"),
);

probe("S1", { normal_beam_W: [4.4, 0, 0, 0, 4.4] }, "tracking", (v) =>
  assert.ok(v.tracking_net_Wh > 39.24),
);
probe("S2", { fastener_clearance_diameter_mm: 3 }, null);
probe("S3", { desk_mm: 26.2, pad_mm: 2.3, jaw_max_mm: 30.8 }, "rework");
probe("S3", { desk_mm: 26.2, pad_mm: 2.3, jaw_min_mm: 30.8 }, "rework");
probe(
  "S4",
  { gap_mm: 30, rings: 3, min_sun_elevation_deg: 10 },
  "rework",
  (v) => assert.ok(v.direct_sun_path),
);
probe(
  "S5",
  { clock_ppm: 5000, max_pulse_hz: 6.7, exposure_s: 10 },
  "rework",
  (v) => assert.ok(v[1].max_actual_hz > 6.7),
);

const radial = {
  locator_error_mm: 0.1,
  bushing_error_mm: 0.2,
  diametral_play_mm: 0,
  allowed_radial_error_mm: 0.3,
};
probe("M1", radial, "candidate", (v) => assert.equal(v.worst_radial_mm, 0.3));
probe("M1", { ...radial, diametral_play_mm: 0.000001 }, "rework");
