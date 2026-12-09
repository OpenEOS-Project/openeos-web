import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { adminApi } from '@/lib/api-client';
import type { CloseTaxRateBody, CreateTaxRateBody } from '@/lib/admin-tax-rates';

const KEY = ['admin', 'tax-rates'] as const;

/** Alle Steuersätze (Super-Admin). */
export function useAdminTaxRates() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await adminApi.listTaxRates()).data,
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
