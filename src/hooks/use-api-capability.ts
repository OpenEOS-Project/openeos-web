'use client';

import { useQuery } from '@tanstack/react-query';

import { deviceApi } from '@/lib/api-client';
import { hasCapability, type ApiCapability } from '@/lib/api-capabilities';
import { deviceQueryEnabled } from '@/lib/device-query-gate';
import { useAuthStore } from '@/stores/auth-store';
import { useDeviceHydration, useDeviceStore } from '@/stores/device-store';

/**
 * Fähigkeit der API für die aktuelle Organisation (Verwaltung). Die Liste
 * kommt mit der Organisation beim Anmelden bzw. Neuladen (`/auth/me`).
 */
export function useOrgCapability(capability: ApiCapability): boolean {
  return useAuthStore((state) => hasCapability(state.currentOrganization?.organization, capability));
}

/**
 * Fähigkeit der API für die Organisation des Geräts (Kasse, Station).
 * Gleiche Abfrage wie `useDeviceCurrency`; solange die Antwort fehlt: nein.
 */
export function useDeviceCapability(capability: ApiCapability): boolean {
  const hasHydrated = useDeviceHydration();
  const status = useDeviceStore((state) => state.status);
  const { data } = useQuery({
    queryKey: ['device-organization'],
    queryFn: () => deviceApi.getOrganization(),
    enabled: deviceQueryEnabled(hasHydrated, status),
  });
  return hasCapability(data?.data, capability);
}
