import { z } from "zod";
import type { ProfileFault } from "../../shared/application/profile-contract";
import type { VapiDB } from "../db";

// Each command uses the profile's queue. Resolve the unlocked database inside
// the queued operation so no command captures a handle across a profile change.
export type ProfileCommandContext = {
  run: <Result>(operation: () => Result | Promise<Result>) => Promise<Result>;
  requireDatabase: () => VapiDB;
};

export class ProfileServiceError extends Error {
  constructor(readonly code: ProfileFault) {
    super(code);
    this.name = "ProfileServiceError";
  }
}

export const parseInput = <Output>(schema: z.ZodType<Output>, input: unknown): Output => {
  const result = schema.safeParse(input);
  if (!result.success) throw new ProfileServiceError("INVALID_INPUT");
  return result.data;
};

export const owner = (ownerId: number) => parseInput(z.number().int().positive(), ownerId);
