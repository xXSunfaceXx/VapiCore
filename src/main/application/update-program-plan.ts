import { z } from "zod";

export const updateProgramFileSchema = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(1024)
    .refine(
      (name) =>
        !name.includes("\\") &&
        name
          .split("/")
          .every(
            (part) =>
              part.length > 0 &&
              part !== "." &&
              part !== ".." &&
              !/[<>:"|?*]/.test(part) &&
              Array.from(part).every((character) => character.charCodeAt(0) >= 32) &&
              !/[. ]$/.test(part) &&
              !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)
          )
    ),
  size: z.number().int().nonnegative().max(0xfffffffe),
  sha256: z.string().regex(/^[a-f0-9]{64}$/)
});
export type UpdateProgramFile = z.infer<typeof updateProgramFileSchema>;
