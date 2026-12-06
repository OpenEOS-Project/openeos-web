'use client';

import { useQuery } from '@tanstack/react-query';

import { organizationsApi } from '@/lib/api-client';

const keys = {
  list: (organizationId: string | undefined) =>
    ['organizations', organizationId, 'tax-rates'] as const,
};

/**
 * Umsatzsteuersätze, die die Organisation heute wählen darf (Server ist
 * maßgeblich; steuerbefreite Organisationen und solche ohne Land bekommen
 * nur 0 %). `data` ist leer, solange geladen wird — Formulare sperren dann
 * das Speichern (`isLoading`).
 */
export function useTaxRates(organizationId: string | undefined) {
  return useQuery({
    queryKey: keys.list(organizationId),
    queryFn: async () => {
      if (!organizationId) throw new Error('Organization ID required');
      const response = await organizationsApi.getTaxRates(organizationId);
      return response.data;
    },
    enabled: !!organizationId,
    staleTime: 5 * 60 * 1000,
  });
}
