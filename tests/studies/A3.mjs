export const change = { min_change_N: 0.025 };
export const invalid = { range_N: -1 };
export function check(a, x, y, file) {
  a.equal(x[0].eligible, true);
  a.ok(Math.abs(x[0].floor_N - 0.040941125497) < 1e-10);
  a.equal(x[1].capacity_ok, false);
  a.ok(y.every((r) => !r.eligible));
  a.equal(file("calibration.csv").toString().trim().split("\n").length, 10);
}
