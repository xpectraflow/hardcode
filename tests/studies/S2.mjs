export const change = { board_width_mm: 72, board_hole_pitch_mm: 60 };
export const invalid = { chassis_pitch_mm: 2 };
export function check(a, x, y, file) {
  a.equal(x.width_mm, 64);
  a.equal(y.width_mm, 72);
  a.ok(Math.abs(y.volume_mm3 - x.volume_mm3 - 8 * x.length_mm * 3) < 1e-5);
  a.equal(x.max_lead_mm - x.min_lead_mm, 30);
  a.equal(file("trials.csv").toString().trim().split("\n").length, 16);
  a.ok(file("carrier.stl").length > 1000);
  a.ok(file("carrier.step", true).length > 1000);
}
