export const currencyCodes = ["EUR", "USD", "GBP", "CHF"] as const;
export type CurrencyCode = (typeof currencyCodes)[number];

export const isCurrencyCode = (value: unknown): value is CurrencyCode =>
  currencyCodes.some((code) => code === value);

export const currencyOrEuro = (value: unknown): CurrencyCode => (isCurrencyCode(value) ? value : "EUR");
