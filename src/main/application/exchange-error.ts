import type { z } from "zod";
import { exchangeFaultSchema } from "../../shared/application/exchange-contract";
export class ExchangeError extends Error {
  constructor(readonly code: z.infer<typeof exchangeFaultSchema>) {
    super(code);
  }
}
