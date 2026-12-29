export const change = { target_pins: [1, 2, 3] };
export const invalid = { target_pins: [2, 2, 3] };
export function check(a, x, y, file) {
  a.equal(x[0].cut_mm, 500);
  a.ok(x.every((r) => r.match));
  a.equal(y.filter((r) => !r.match).length, 2);
  a.match(file("continuity.csv", true).toString(), /1,2,closed/);
  a.match(file("pin-map.txt").toString(), /J2.2/);
  a.equal(
    file("continuity.csv").toString(),
    file("continuity.csv", true).toString(),
  );
}
