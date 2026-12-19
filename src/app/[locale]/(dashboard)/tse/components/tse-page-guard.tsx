'use client';

import { useEffect, type ReactNode } from 'react';

import { useDeployment } from '@/components/providers/setup-provider';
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
  const allowed = isAdmin && isTseMenuVisible(organization, { selfHosted });

  useEffect(() => {
    if (!isLoading && !allowed) {
      router.replace('/dashboard');
    }
  }, [isLoading, allowed, router]);

  // Wie AdminGuard: lieber nichts zeigen als kurz die geschützte Seite.
  if (isLoading || !allowed) return null;

  return <>{children}</>;
}
