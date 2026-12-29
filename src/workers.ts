import { spawn } from "node:child_process";
import { join } from "node:path";
import { z } from "zod";

export const specSchema = z.strictObject({
  length_mm: z.int().positive(),
  width_mm: z.int().positive(),
  thicknesses_mm: z.array(z.int().positive()).min(1).max(32),
  tip_load_n: z.number().positive(),
  max_deflection_mm: z.number().positive(),
  max_stress_mpa: z.number().positive(),
  max_price_usd: z.number().positive(),
});
export const cad = z.enum(["freecad", "build123d"]);
export const inventory = z.enum(["catalog", "odoo"]);
export const designSchema = z.strictObject({
  lightest: z.boolean().optional(),
  spec: specSchema,
  cad: cad.default("freecad"),
  inventory: inventory.default("catalog"),
});
const positive = z.number().positive();
export const results = {
  cad: z.object({
    extents_mm: z.array(positive).length(3),
    volume_mm3: positive,
  }),
  analysis: z.object({ deflection_mm: positive, stress_mpa: positive }),
  inventory: z
    .object({ available: z.number().nonnegative(), price_usd: positive })
    .nullable(),
};
type Plate = { length: number; width: number; thickness: number };
type Jobs = {
  cad: { folder: string; cad: z.infer<typeof cad> };
  analysis: { load: number };
  inventory: { inventory: z.infer<typeof inventory>; catalogSnapshot?: string };
};
export async function worker<K extends keyof Jobs>(
  operation: K,
  plate: Plate,
  args: Jobs[K],
): Promise<z.output<(typeof results)[K]>> {
  const python = join(
    import.meta.dirname,
    "..",
    ".venv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  const child = spawn(python, ["-m", "hardcode.worker"], {
    windowsHide: true,
    timeout: 360000,
  });
  let out = "",
    err = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (out += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (err += chunk));
  await new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(operation + " failed: " + err.slice(-2000))),
    );
    child.stdin.end(JSON.stringify({ operation, plate, ...args }));
  });
  return results[operation].parse(JSON.parse(out)) as z.output<
    (typeof results)[K]
  >;
}
