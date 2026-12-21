'use client';

import { useEffect, type ReactNode } from 'react';

import { useDeployment } from '@/components/providers/setup-provider';
import { useWidestOperatingMode } from '@/hooks/use-operating-mode';
import { usePermissions } from '@/hooks/use-permissions';
import { useRouter } from '@/i18n/routing';
import { isTseMenuVisible } from '@/lib/tse';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Schützt die Seite „Cloud-TSE“ wie die Seitenleiste ihren Eintrag: nur
 * Admins, und nur wo es die Cloud-TSE gibt oder gab (isTseMenuVisible).
 * Deckt den direkt eingegebenen Link ab — etwa aus einer alten Mail —
 * und schickt sonst aufs Dashboard.
 */
export function TsePageGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { isLoading, isAdmin } = usePermissions();
  const organization = useAuthStore((state) => state.currentOrganization?.organization);
  const selfHosted = useDeployment().mode === 'selfhosted';
  const widest = useWidestOperatingMode();
  const allowed = isAdmin && isTseMenuVisible(organization && { ...organization, operatingMode: widest.mode }, { selfHosted });
  // Die Veranstaltungen können den Zugang erst öffnen — vorher nicht wegschicken.
  const loading = isLoading || (!allowed && widest.isLoading);

  useEffect(() => {
    if (!loading && !allowed) {
      router.replace('/dashboard');
    }
  }, [loading, allowed, router]);

  // Wie AdminGuard: lieber nichts zeigen als kurz die geschützte Seite.
  if (loading || !allowed) return null;

  return <>{children}</>;
}
