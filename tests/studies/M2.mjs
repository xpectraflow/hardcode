export const change = {
  cups: [
    { diameter_mm: 50, mass_g: 80, crush_limit_per_jaw_N: 3 },
    { diameter_mm: 75, mass_g: 100, crush_limit_per_jaw_N: 4 },
    { diameter_mm: 30, mass_g: 30, crush_limit_per_jaw_N: 2 },
  ],
};
export const invalid = { friction: 0 };
export function check(a, x, y, file) {
  a.ok(x.every((c) => c.possible));
  a.ok(Math.abs(x[0].min_per_jaw_N - 2.615106667) < 1e-6);
  a.equal(y[2].possible, false);
  a.equal(file("sweep.csv").toString().trim().split("\n").length, 42);
}
