export const change = {
  normal_beam_W: [0, 0, 50, 0, 0],
  diffuse_W: [6, 6, 6, 6, 6],
};
export const invalid = { bin_hours: 5 };
export function check(a, x, y, file) {
  a.equal(x.travel_deg, 220);
  a.equal(x.losses_Wh, 9);
  a.ok(x.tracking_net_Wh > x.fixed_Wh);
  a.equal(y.fixed_Wh, 160);
  a.equal(y.tracking_net_Wh, 157.6);
  a.match(file("motion.svg").toString(), /Panel normal/);
}
