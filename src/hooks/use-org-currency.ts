'use client';

import { useMemo } from 'react';
import { useLocale } from 'next-intl';

import { currencyFromOrg } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';
import { useAuthStore } from '@/stores/auth-store';
import { toIntlLocale } from '@/utils/format';

/**
 * Waehrung der aktuellen Organisation (Verwaltung) samt Intl-Locale, die das
 * Land der Organisation beruecksichtigt (CH: de-CH/en-CH). Ohne Deskriptor
 * (aeltere API) gilt EUR.
 */
export function useOrgCurrency(): { currency: CurrencyDefinition; intlLocale: string } {
  const locale = useLocale();
  const organization = useAuthStore((state) => state.currentOrganization?.organization);
  return useMemo(
    () => ({
      currency: currencyFromOrg(organization),
      intlLocale: toIntlLocale(locale, organization?.country),
    }),
    [locale, organization],
  );
}
