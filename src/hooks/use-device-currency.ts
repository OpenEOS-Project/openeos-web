'use client';

import { useQuery } from '@tanstack/react-query';

import { deviceApi } from '@/lib/api-client';
import { currencyFromOrg } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';

/**
 * Waehrung der Organisation des Geraets (Kasse, Kundenanzeige, Station).
 * Gleiche Abfrage wie die Kassenseite (`['device-organization']`); solange
 * die Antwort fehlt oder keinen Deskriptor traegt (aeltere API), gilt EUR.
 */
export function useDeviceCurrency(): CurrencyDefinition {
  const { data } = useQuery({
    queryKey: ['device-organization'],
    queryFn: () => deviceApi.getOrganization(),
  });
  return currencyFromOrg(data?.data);
}
