'use client';

import { useEffect, type ReactNode } from 'react';

import { usePermissions } from '@/hooks/use-permissions';
import { useRouter } from '@/i18n/routing';

/**
 * Seiten des Betreibers (/admin/…). Die Seitenleiste zeigt sie nur
 * Super-Admins; das hier deckt den direkt eingegebenen Link ab — sonst
 * fragte die Seite die API endlos mit 403 ab. Aufbau wie AdminGuard.
 */
export function SuperAdminGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { isLoading, isSuperAdmin } = usePermissions();

  useEffect(() => {
    if (!isLoading && !isSuperAdmin) {
      router.replace('/dashboard');
    }
  }, [isLoading, isSuperAdmin, router]);

  if (isLoading || !isSuperAdmin) return null;

  return <>{children}</>;
}
