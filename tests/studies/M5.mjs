export const change = {
  variants: [
    {
      id: "RevA",
      width_mm: 80,
      depth_mm: 60,
      datums: ["base", "left", "front"],
    },
    { id: "RevB", width_mm: 94, depth_mm: 60, datums: ["base", "front"] },
  ],
};
export const invalid = { variants: [] };
export function check(a, x, y, file) {
  a.equal(x.required_travel_mm, 14);
  a.equal(x.shared, true);
  a.equal(y.shared, false);
  a.deepEqual(y.missing, ["left"]);
  a.match(file("nest.svg").toString(), /RevB/);
}
