'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { deviceApi } from '@/lib/api-client';
import { deviceQueryEnabled } from '@/lib/device-query-gate';
import { useDeviceHydration, useDeviceStore } from '@/stores/device-store';
import { effectiveCurrency } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';

/**
 * Waehrung der Organisation des Geraets (Kasse, Kundenanzeige, Station).
 * Gleiche Abfrage wie die Kassenseite (`['device-organization']`); solange
 * die Antwort fehlt oder keinen Deskriptor traegt (aeltere API), gilt EUR;
 * ohne Faehigkeit `rounding` der Schritt 0.01 (`effectiveCurrency`).
 */
export function useDeviceCurrency(): CurrencyDefinition {
  const hasHydrated = useDeviceHydration();
  const status = useDeviceStore((state) => state.status);
  const { data } = useQuery({
    queryKey: ['device-organization'],
    queryFn: () => deviceApi.getOrganization(),
    enabled: deviceQueryEnabled(hasHydrated, status),
  });
  const organization = data?.data;
  return useMemo(() => effectiveCurrency(organization), [organization]);
}
