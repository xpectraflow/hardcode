export const change = { datum_offset_mm: 26 };
export const invalid = { diametral_play_mm: -0.1 };
export function check(a, x, y, file) {
  a.equal(x.centers_x_mm[0], 23);
  a.ok(Math.abs(x.worst_radial_mm - 0.09) < 1e-8);
  a.equal(y.centers_x_mm[1], 91);
  a.ok(y.minimum_edge_mm < x.minimum_edge_mm);
  a.match(file("jig.svg").toString(), /cx="23.0"/);
}
