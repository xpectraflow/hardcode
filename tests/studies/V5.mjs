export const change = {
  drivers: [
    { id: "A", min_mm: 740, max_mm: 790 },
    { id: "B", min_mm: 860, max_mm: 910 },
    { id: "C", min_mm: 590, max_mm: 680 },
  ],
};
export const invalid = { pitch_mm: 0 };
export function check(a, x, y, file) {
  a.deepEqual(x[0].reachable_mm, [750, 775]);
  a.deepEqual(x[1].reachable_mm, [875, 900]);
  a.equal(y[2].covered, false);
  a.match(file("buck.svg").toString(), /Seat back/);
  a.match(file("stops.csv").toString(), /925,920,930|925.0,920.0,930.0/);
}
