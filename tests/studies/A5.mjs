export const change = { span_mm: 900 };
export const invalid = { rigidity_Nm2: [0, 50] };
export function check(a, x, y, file) {
  a.ok(Math.abs(x[0].peak_mm - 1.8) < 1e-8);
  a.equal(x[1].peak_mm, x[0].peak_mm / 2);
  a.equal(y[0].within_gauge, false);
  a.ok(Math.abs(y[0].peak_mm / x[0].peak_mm - 3.375) < 1e-8);
  a.match(file("deflection.svg").toString(), /Spar 2/);
  a.match(file("layout.txt", true).toString(), /450/);
}
