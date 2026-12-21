'use client';

import { useTranslations } from 'next-intl';

import { CashWithoutTseNotice } from '@/components/shared/operating-mode-notices';
import { useWidestOperatingMode } from '@/hooks/use-operating-mode';
import { usePermissions } from '@/hooks/use-permissions';
import { Link } from '@/i18n/routing';
import { dashboardNoticeKind, OPERATING_MODE_SETTINGS_HREF } from '@/lib/operating-mode';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Hinweis im Dashboard (nicht wegklickbar, solange er gilt): Bargeld ohne
 * TSE, freigegeben vom Betreiber der eigenen Installation
 * (`ALLOW_CASH_WITHOUT_TSE`) – Warnung zu § 146a AO. Nur für Admins.
 * Fehlt das Land, fragt der Dialog „Land festlegen“ (CountryRequiredDialog)
 * die Admins danach; Länderhinweise stehen in Einstellungen → Organisation
 * → Betriebsart.
 */
export function OperatingModeHint() {
  const t = useTranslations('operatingMode');
  const organization = useAuthStore((state) => state.currentOrganization?.organization);
  const { isAdmin } = usePermissions();
  const widest = useWidestOperatingMode({ upcomingOnly: true });
  const kind = dashboardNoticeKind(
    organization && { ...organization, cashWithoutTseByOperator: widest.cashWithoutTseByOperator },
  );
  if (!kind || !isAdmin) return null;

  return (
    <CashWithoutTseNotice
      action={
        <Link href={OPERATING_MODE_SETTINGS_HREF} className="notice-link">
          {t('settingsLink')}
        </Link>
      }
    />
  );
}
