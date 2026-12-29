export const change = { mass_g: 400 };
export const invalid = { mass_g: 0 };
export function check(a, x, y, file) {
  a.ok(Math.abs(x[0].natural_hz - 20.13168484) < 1e-6);
  a.deepEqual(x[0].risks, []);
  a.ok(x[1].risks.includes("near resonance"));
  a.equal(y[1].natural_hz, x[0].natural_hz);
  a.ok(y[0].risks.includes("sag"));
  a.deepEqual(y[1].risks, []);
  a.equal(file("response.csv").toString().trim().split("\n").length, 7);
}
