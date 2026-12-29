export const change = { exposure_s: 120 };
export const invalid = { efficiency: 1.1 };
export function check(a, x, y, file) {
  a.equal(x[0].within_budget, false);
  a.ok(x[0].torque_margin_Nm < 0);
  a.equal(x[1].step_arcsec, 2.25);
  a.ok(x[1].within_budget);
  a.equal(y[1].drift_arcsec, 2 * x[1].drift_arcsec);
  a.equal(y[1].within_budget, false);
  a.match(file("drive.csv").toString(), /torque_margin_Nm/);
}
