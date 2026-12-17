import { hasCapability, type CapabilitySource } from '@/lib/api-capabilities';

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

/**
 * Waehrung, mit der die Oberflaeche rechnet: der Deskriptor der Organisation,
 * aber mit Rundungsschritt 0.01, solange die API die Faehigkeit `rounding`
 * nicht meldet. Eine API ohne Rundung bucht centgenau; Kasse, Kundenanzeige,
 * Teilzahlung und Betragseingaben runden und pruefen dann nichts (wie vorher).
 */
export function effectiveCurrency(
  org: ({ currency?: CurrencyDefinition | null } & CapabilitySource) | null | undefined,
): CurrencyDefinition {
  const currency = currencyFromOrg(org);
  if (currency.roundingStep <= 0.01 || hasCapability(org, 'rounding')) return currency;
  return { ...currency, roundingStep: 0.01 };
}
