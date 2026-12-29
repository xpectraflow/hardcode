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
  const svg = file("motion.svg").toString();
  a.match(svg, /Panel normal/);
  a.match(svg, />10<\/text>/);
  const points = svg
    .match(/<polyline points="([^"]+)"/)[1]
    .split(" ")
    .map((pair) => pair.split(",").map(Number));
  a.equal(points.length, 12);
  a.deepEqual(points[0], [75, 235]);
  a.deepEqual(points.at(-1), [775, 235]);
  a.equal(points[1][1], 395);
  for (let i = 0; i < 5; i++) {
    const [start, end] = points.slice(1 + 2 * i, 3 + 2 * i);
    a.equal(start[0], 75 + 140 * i);
    a.deepEqual(end, [start[0] + 140, start[1]]);
  }
}
