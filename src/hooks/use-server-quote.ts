'use client';

import { serverQuoteEnabled } from '@/lib/api-capabilities';
import { useDeviceCapability, useOrgCapability } from './use-api-capability';
import { useDeviceCurrency } from './use-device-currency';
import { useOrgCurrency } from './use-org-currency';

/**
 * Kasse: Zahlbetrag von der API, `expectedTotal`/`requestId` und
 * Wiederholung (`payment-quote`) — nur außerhalb des Euro.
 */
export function useDeviceServerQuote(): boolean {
  const capable = useDeviceCapability('payment-quote');
  const currency = useDeviceCurrency();
  return serverQuoteEnabled(capable, currency);
}

/** Verwaltung: Prüfhinweise an Bestellungen (`payment-quote`) — nur außerhalb des Euro. */
export function useOrgServerQuote(): boolean {
  const capable = useOrgCapability('payment-quote');
  const { currency } = useOrgCurrency();
  return serverQuoteEnabled(capable, currency);
}
