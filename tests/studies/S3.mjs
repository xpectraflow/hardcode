export const change = { desk_mm: 46 };
export const invalid = { jaw_min_mm: 55 };
export function check(a, x, y, file) {
  a.equal(x.hand_force_N, 5);
  a.equal(x.opening_mm, 38);
  a.ok(x.desk_fits);
  a.equal(y.desk_fits, false);
  a.match(file("fit.csv").toString(), /preferred hand/);
  a.match(file("mount.svg", true).toString(), /52.0 mm/);
}
