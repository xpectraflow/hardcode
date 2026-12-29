export const change = { port_center_z_mm: 68 };
export const invalid = { port_center_z_mm: 101 };
export function check(a, x, y, file) {
  a.deepEqual(x.interference, ["battery"]);
  a.deepEqual(y.interference, []);
  a.ok(y.volume_mm3 > 35000);
  a.match(file("section.svg").toString(), /Battery/);
  a.ok(file("shell.stl", true).length > 1000);
  a.ok(file("shell.step", true).length > 1000);
}
