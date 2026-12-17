'use client';

import { hasCapability, type ApiCapability } from '@/lib/api-capabilities';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Fähigkeit der API für die aktuelle Organisation (Verwaltung). Die Liste
 * kommt mit der Organisation beim Anmelden bzw. Neuladen (`/auth/me`).
 */
export function useOrgCapability(capability: ApiCapability): boolean {
  return useAuthStore((state) => hasCapability(state.currentOrganization?.organization, capability));
}
