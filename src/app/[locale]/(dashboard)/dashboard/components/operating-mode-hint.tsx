'use client';

import { useTranslations } from 'next-intl';

import { CashWithoutTseNotice, LegacyNotice, SetCountryNotice } from '@/components/shared/operating-mode-notices';
import { usePermissions } from '@/hooks/use-permissions';
import { Link } from '@/i18n/routing';
import { dashboardNoticeKind, OPERATING_MODE_SETTINGS_HREF } from '@/lib/operating-mode';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Hinweis im Dashboard (nicht wegklickbar, solange er gilt):
 * - ohne Land: Bitte, das Land einmal festzulegen,
 * - Bestand in Deutschland: TSE-Pflicht und Bitte um die Wahl der
 *   Betriebsart (kein automatischer Wechsel) – auch auf einer eigenen
 *   Installation, dort mit eigenem Text (ohne Cloud-TSE von OpenEOS),
 * - Bargeld ohne TSE, freigegeben vom Betreiber der eigenen Installation
 *   (`ALLOW_CASH_WITHOUT_TSE`): Warnung zu § 146a AO.
 * Nur für Admins – sie legen Land und Betriebsart fest.
 * Länderhinweise und die sanfte Bitte für Bestand außerhalb Deutschlands
 * stehen nur in Einstellungen → Organisation → Betriebsart.
 */
export function OperatingModeHint() {
  const t = useTranslations('operatingMode');
  const organization = useAuthStore((state) => state.currentOrganization?.organization);
  const { isAdmin } = usePermissions();
  const kind = dashboardNoticeKind(organization);
  if (!kind || !isAdmin) return null;

  const settingsLink = (
    <Link href={OPERATING_MODE_SETTINGS_HREF} className="notice-link">
      {t('settingsLink')}
    </Link>
  );

  if (kind === 'set_country') {
    return <SetCountryNotice isAdmin action={organization?.operatingModeLegacy ? settingsLink : undefined} />;
  }
  if (kind === 'cash_without_tse') return <CashWithoutTseNotice action={settingsLink} />;
  return <LegacyNotice kind="de" hasCountry isAdmin action={settingsLink} />;
}
