export const change = {
  ducts: [
    { id: "Standard", width_mm: 120, height_mm: 100, total_loss_K: 2 },
    { id: "compact", width_mm: 160, height_mm: 100, total_loss_K: 2.5 },
  ],
};
export const invalid = { pressure_budget_Pa: 0 };
export function check(a, x, y, file) {
  a.equal(x[0].speed_m_s, 10);
  a.equal(x[0].air_capacity_W, 3600);
  a.equal(x[0].meets_air_budget, true);
  a.equal(y[0].meets_air_budget, false);
  a.ok(y[0].required_Pa > 120);
  a.deepEqual(x[1], y[1]);
  a.match(file("ducts.csv").toString(), /Standard,0.02/);
}
