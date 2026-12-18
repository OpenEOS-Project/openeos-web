'use client';

import { useTranslations } from 'next-intl';

import { Link } from '@/i18n/routing';
import { kassenmeldungMissingKeys } from '@/utils/kassenmeldung-attention';

import { NoticeBanner } from '@/components/shared/operating-mode-notices';

import { useLocaleFormat } from '@/hooks/use-locale-format';
import { usePermissions } from '@/hooks/use-permissions';
import { useKassenmeldungAttention } from '@/hooks/use-tax-office-notifications';

/**
 * Kassenmeldung wartet auf Angaben des Vereins (Rechtsform, Datenschutz-
 * Hinweise der Steuerverwaltung, Stammdaten): Hinweis im Dashboard für
 * Admins mit Link zur Seite „Kassenmeldung“. Dazu kommt eine Mail an die
 * Admins (API, höchstens alle drei Tage).
 */
export function KassenmeldungHint({ organizationId }: { organizationId: string }) {
  const t = useTranslations('dashboard.kassenmeldung');
  const { formatDate } = useLocaleFormat();
  const { isAdmin } = usePermissions();
  const attention = useKassenmeldungAttention(organizationId, isAdmin);
  const data = attention.data;
  if (!isAdmin || !data || data.waiting === 0) return null;

  const items = kassenmeldungMissingKeys(data.missing).map((key) => t(`missing.${key}`));
  return (
    <NoticeBanner tone="warn" title={t('title')} testId="kassenmeldung-hint">
      <p className="mode-notice__p">{t('text', { items: items.join(', ') })}</p>
      <p className="mode-notice__p mode-notice__muted">
        {data.dueAt && (
          <>
            {t('due', { date: formatDate(data.dueAt) })}
            {' · '}
          </>
        )}
        <Link href={data.path || '/legal/kassenmeldung'} className="notice-link">
          {t('link')}
        </Link>
      </p>
    </NoticeBanner>
  );
}
