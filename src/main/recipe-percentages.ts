// Inputs are the finite, nonnegative percentages accepted by the recipe exchange contract.
export function sumRecipePercents(values: readonly number[]) {
  if (values.length === 1) return values[0]!;
  // Add decimal digits exactly and round once when writing the SQLite REAL value.
  // Number.toString() also covers tiny accepted percentages in scientific notation.
  let coefficient = 0n;
  let exponent = 0;
  for (const value of values) {
    const [mantissa, power] = String(value).split("e");
    const [whole, fraction = ""] = mantissa!.split(".");
    const digits = BigInt(whole + fraction);
    const scale = Number(power ?? 0) - fraction.length;
    if (scale < exponent) {
      coefficient *= 10n ** BigInt(exponent - scale);
      exponent = scale;
    }
    coefficient += digits * 10n ** BigInt(scale - exponent);
  }
  return Number(`${coefficient}e${exponent}`);
}
