import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { adminApi } from '@/lib/api-client';
import { adminTaxRatesUnsupported, type CloseTaxRateBody, type CreateTaxRateBody } from '@/lib/admin-tax-rates';

const KEY = ['admin', 'tax-rates'] as const;

/** Alle Steuersätze (Super-Admin). */
export function useAdminTaxRates() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await adminApi.listTaxRates()).data,
    // Ältere API (404): kein erneuter Versuch, die Seite zeigt einen Hinweis.
    retry: (failureCount, error) => !adminTaxRatesUnsupported(error) && failureCount < 3,
  });
}

export function useCreateTaxRate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTaxRateBody) => adminApi.createTaxRate(body),
    // Der Nachfolger beendet zugleich den bisherigen Satz: Liste neu laden.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

export function useCloseTaxRate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: CloseTaxRateBody }) => adminApi.closeTaxRate(id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}
