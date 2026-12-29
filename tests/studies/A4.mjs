export const change = { stationary: true };
export const invalid = { side_overlap: 1 };
export function check(a, x, y, file) {
  a.equal(x.frames, 3 * 297);
  a.equal(x.options[0].motion_compatible, true);
  a.equal(y.options[0].motion_compatible, false);
  a.equal(y.frames, x.frames);
  a.ok(y.missing.length >= 3);
  a.match(file("concepts.csv", true).toString(), /fixed wing only,False/);
}
