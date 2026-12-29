export const change = { drawer_depth_mm: 130 };
export const invalid = { wall_mm: 0 };
export function check(a, x, y, file) {
  a.ok(x.every((p) => p.bed && p.drawer));
  a.equal(x[0].width, 186);
  a.equal(x[1].y, 71);
  a.equal(y[1].drawer, false);
  a.ok(file("tray-3.stl").length > 300);
  a.match(file("layout.svg").toString(), /Calipers/);
}
