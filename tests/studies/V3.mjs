export const change = {
  upper_pivots_mm: [
    [0, 200],
    [40, 260],
  ],
};
export const invalid = {
  upper_pivots_mm: [
    [310, 200],
    [40, 220],
  ],
};
export function check(a, x, y, file) {
  a.ok(Math.abs(x[0].bump_deg) < 1e-7);
  a.match(file("camber.svg").toString(),/joint limit at/);a.equal(x[0].warning_at_mm.length, 0);
  a.ok(x[1].bump_deg > 0);
  a.ok(y[1].bump_deg > x[1].bump_deg);
  a.ok(y[1].warning_at_mm.length > 0);
  a.match(file("camber.svg").toString(), /Layout 2/);
  a.equal(file("sweep.csv").toString().trim().split("\n").length, 83);
}
