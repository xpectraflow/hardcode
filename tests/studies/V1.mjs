export const change = { board_width_mm: 130 };
export const invalid = { screen_width_mm: 130 };
export function check(a, x, y, file) {
  a.equal(x.right_gap_mm, 7);
  a.equal(y.right_gap_mm, -3);
  a.equal(y.fit, false);
  a.ok(Math.abs(x.volume_mm3 - (160 * 94 - 92 * 55) * 3) < 1e-4);
  a.ok(file("bezel.step").length > 500);
  a.match(file("clearance.svg", true).toString(), /-3 mm/);
}
