'use client';

import { useCallback } from 'react';
import { useLocale } from 'next-intl';

import { useDeviceCurrency } from '@/hooks/use-device-currency';
import { formatDevicePrice } from '@/lib/money/format-money';

/**
 * Betrag in der Waehrung der Geraete-Organisation.
 *
 * Euro folgt der Sprache der Oberflaeche, wie bisher (3122c4d): auf einer
 * englisch eingestellten Kasse `€3.50`, auf einer deutschen `3,50 €`.
 * Andere Waehrungen (CHF) stehen nach ihrem Deskriptor wie auf dem Beleg
 * (`CHF 1'234.50`).
 */
export function useFormatPrice() {
  const locale = useLocale();
  const currency = useDeviceCurrency();
  return useCallback((amount: number | string) => formatDevicePrice(amount, currency, locale), [currency, locale]);
}
