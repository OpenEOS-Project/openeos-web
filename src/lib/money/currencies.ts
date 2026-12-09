import type { CurrencyDefinition } from './types';

/** Entspricht dem EUR-Eintrag der API-Registry; Fallback fuer Organisationen ohne Waehrungsdeskriptor. */
export const EUR_FALLBACK: CurrencyDefinition = Object.freeze({
  code: 'EUR',
  minorUnits: 2,
  symbol: '€',
  short: '€',
  ascii: 'EUR',
  roundingStep: 0.01,
  format: Object.freeze({
    decimalSeparator: ',',
    groupSeparator: '.',
    symbolFirst: false,
  }),
});

export function currencyFromOrg(
  org: { currency?: CurrencyDefinition | null } | null | undefined,
): CurrencyDefinition {
  return org?.currency ?? EUR_FALLBACK;
}
