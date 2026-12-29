export const change = { wind_m_s: 0 };
export const invalid = { bore_mm: 18 };
export function check(a, x, y, file) {
  a.equal(x.stack_mm, 62);
  a.ok(
    Math.abs(x.solid_mm3 - 2 * Math.PI * (6 * (3600 - 12) - 5 * 256)) < 1e-4,
  );
  a.equal(y.wind_m_s, 0);
  a.equal(y.bias_verified, false);
  a.match(file("comparison.csv", true).toString(), /0.0,noon/);
  for (const p of ["lid", "ring"])
    for (const ext of ["stl", "step"]) a.ok(file(p + "." + ext).length > 1000);
}
