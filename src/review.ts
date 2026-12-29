import { z } from "zod";
export function matchedDecision(
  value: unknown,
  id: string,
  revision: number | undefined,
  sha: string,
) {
  const parsed = z
    .strictObject({
      run_id: z.literal(id),
      revision: z.int().positive(),
      state_sha256: z.literal(sha),
      status: z.enum(["accepted", "rejected"]),
      reason: z.string().regex(/\S/),
    })
    .safeParse(value);
  return parsed.success && parsed.data.revision === revision
    ? parsed.data
    : null;
}
