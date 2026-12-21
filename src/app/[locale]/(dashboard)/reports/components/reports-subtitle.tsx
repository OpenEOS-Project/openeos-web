'use client';

import { useTranslations } from 'next-intl';

import { useWidestOperatingMode } from '@/hooks/use-operating-mode';

/** Untertitel der Auswertung — gibt es nur „Nur Bons“, ohne „Umsatz“. */
export function ReportsSubtitle() {
  const t = useTranslations('reports');
  const orderOnly = useWidestOperatingMode().ordersOnly;
  return <p className="app-page-head__sub">{orderOnly ? t('orderOnly.pageSubtitle') : t('subtitle')}</p>;
}
