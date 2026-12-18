'use client';

import { useMemo } from 'react';
import { useLocale } from 'next-intl';

import { effectiveCurrency } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';
import { useAuthStore } from '@/stores/auth-store';
import { toIntlLocale } from '@/utils/format';

/**
 * Waehrung der aktuellen Organisation (Verwaltung) samt Intl-Locale, die das
 * Land der Organisation beruecksichtigt (CH: de-CH/en-CH). Ohne Deskriptor
 * (aeltere API) gilt EUR; ohne Faehigkeit `rounding` der Schritt 0.01
 * (`effectiveCurrency`).
 */
export function useOrgCurrency(): { currency: CurrencyDefinition; intlLocale: string } {
  const locale = useLocale();
  const organization = useAuthStore((state) => state.currentOrganization?.organization);
  return useMemo(
    () => ({
      currency: effectiveCurrency(organization),
      intlLocale: toIntlLocale(locale, organization?.country),
    }),
    [locale, organization],
  );
}
