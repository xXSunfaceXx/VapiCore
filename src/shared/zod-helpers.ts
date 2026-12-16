import { currencyCodes } from "./currency";
import { z } from "zod";

export const nonNegativeNumberSchema = z.number().finite().min(0);
export const positiveNumberSchema = z.number().finite().positive();
export const percentageSchema = z.number().finite().min(0).max(100);
export const binaryFlagSchema = z.union([z.literal(0), z.literal(1)]);

export const currencySchema = z.enum(currencyCodes);
