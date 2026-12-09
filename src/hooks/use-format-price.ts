'use client';

import { useCallback } from 'react';

import { useDeviceCurrency } from '@/hooks/use-device-currency';
import { formatMoney } from '@/lib/money/format-money';

/**
 * Betrag in der Waehrung der Geraete-Organisation, nach deren Deskriptor
 * formatiert (EUR `1.234,50 €`, CHF `CHF 1'234.50`) — unabhaengig von der
 * Sprache der Oberflaeche, wie auf dem Beleg.
 */
export function useFormatPrice() {
  const currency = useDeviceCurrency();
  return useCallback((amount: number | string) => formatMoney(amount, currency), [currency]);
}
