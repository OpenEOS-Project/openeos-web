'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useOrgCapability } from '@/hooks/use-api-capability';
import { useOrganization } from '@/hooks/use-organizations';
import { organizationsApi } from '@/lib/api-client';
import type { TaxRateOption } from '@/lib/money/types';
import { legacyTaxRateOptions, taxRatesQueryEnabled } from '@/lib/tax-rate-options';

const keys = {
  list: (organizationId: string | undefined, scope: 'country' | undefined) =>
    ['organizations', organizationId, 'tax-rates', scope ?? 'allowed'] as const,
};

export interface TaxRatesResult {
  /** Sätze; `undefined`, solange die API sie lädt (Formulare sperren dann das Speichern). */
  data: TaxRateOption[] | undefined;
  isError: boolean;
  /** `true`: ältere API ohne `tax-rates`, die Sätze kommen aus der festen Liste. */
  legacy: boolean;
}

/**
 * Umsatzsteuersätze, die die Organisation heute wählen darf (Server ist
 * maßgeblich; steuerbefreite Organisationen und solche ohne Land bekommen
 * nur 0 %). Mit `scope: 'country'` die Sätze des Landes unabhängig vom
 * Steuerstatus (Hinweis beim Wechsel zu steuerpflichtig).
 *
 * Nur mit der Fähigkeit `tax-rates` fragt der Hook die API. Ohne sie
 * (ältere API) gelten die Sätze der festen Liste
 * (`src/lib/legacy-tax-rates.ts`) wie bisher: dann ist `data` sofort da und
 * nichts sperrt das Speichern. Ohne Organisation bleibt `data` leer.
 */
export function useTaxRates(organizationId: string | undefined, scope?: 'country'): TaxRatesResult {
  const capable = useOrgCapability('tax-rates');
  const query = useQuery({
    queryKey: keys.list(organizationId, scope),
    queryFn: async () => {
      if (!organizationId) throw new Error('Organization ID required');
      const response = await organizationsApi.getTaxRates(organizationId, scope);
      return response.data;
    },
    enabled: taxRatesQueryEnabled(capable, organizationId),
    staleTime: 5 * 60 * 1000,
  });
  // Rückfall: Land und Steuerstatus aus GET /organizations/:id, wie die Formulare vorher.
  const { data: organization } = useOrganization(!capable && organizationId ? organizationId : '');
  const legacyRates = useMemo(
    () => (organizationId ? legacyTaxRateOptions(organization, scope) : undefined),
    [organizationId, organization, scope],
  );

  if (capable) return { data: query.data, isError: query.isError, legacy: false };
  return { data: legacyRates, isError: false, legacy: true };
}
