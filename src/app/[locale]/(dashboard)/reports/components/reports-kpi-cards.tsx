'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { SalesReport } from '@/types/report';
import { useOrgCurrency } from '@/hooks/use-org-currency';
import { formatCurrency, formatPercent } from '@/utils/format';

interface ReportsKpiCardsProps {
  data: SalesReport | undefined;
  isLoading: boolean;
  /** „Nur Bons“: nur Bestellungen, Artikel und Storno — keine Beträge (kein Umsatz, Bon oder Pfand). */
  orderOnly?: boolean;
}

export function ReportsKpiCards({ data, isLoading, orderOnly = false }: ReportsKpiCardsProps) {
  const t = useTranslations('reports');
  const locale = useLocale();
  const { currency, intlLocale } = useOrgCurrency();

  const val = (v: number | undefined) => (isLoading || v === undefined ? '—' : formatCurrency(v, intlLocale, currency.code));
  const numVal = (v: number | undefined) => (isLoading || v === undefined ? '—' : String(v));

  const cancellationCard = (
    <div className="stat-card">
      <div className="stat-card__label">{t('kpi.cancellationRate')}</div>
      <div className="stat-card__value">
        {isLoading || data?.cancellationRate === undefined ? '—' : formatPercent(data.cancellationRate, locale)}
      </div>
      <div className="stat-card__sub">
        {isLoading || !data ? '—' : t('kpi.cancellationRateSub', { count: data.cancelledOrders })}
      </div>
    </div>
  );

  if (orderOnly) {
    return (
      <div className="stat-cards">
        <div className="stat-card stat-card--accent">
          <div className="stat-card__label">{t('kpi.orders')}</div>
          <div className="stat-card__value">{numVal(data?.totalOrders)}</div>
          <div className="stat-card__sub">{t('orderOnly.kpi.itemsOrdered', { count: data?.totalItemsSold ?? 0 })}</div>
        </div>

        {cancellationCard}
      </div>
    );
  }

  return (
    <div className="stat-cards">
      <div className="stat-card stat-card--accent">
        <div className="stat-card__label">{t('kpi.revenue')}</div>
        <div className="stat-card__value">{val(data?.totalRevenue)}</div>
        <div className="stat-card__sub">{t('kpi.revenueSub')}</div>
      </div>

      <div className="stat-card">
        <div className="stat-card__label">{t('kpi.orders')}</div>
        <div className="stat-card__value">{numVal(data?.totalOrders)}</div>
        <div className="stat-card__sub">{t('kpi.itemsSold', { count: data?.totalItemsSold ?? 0 })}</div>
      </div>

      <div className="stat-card">
        <div className="stat-card__label">{t('kpi.avgOrder')}</div>
        <div className="stat-card__value">{val(data?.averageOrderValue)}</div>
        <div className="stat-card__sub">{t('kpi.avgOrderSub')}</div>
      </div>

      <div className="stat-card">
        <div className="stat-card__label">{t('kpi.pfand')}</div>
        <div className="stat-card__value">{val(data?.pfandBalance)}</div>
        <div className="stat-card__sub">
          {isLoading || !data
            ? '—'
            : t('kpi.pfandDetail', {
                collected: formatCurrency(data.pfandCollected, intlLocale, currency.code),
                returned: formatCurrency(data.pfandReturned, intlLocale, currency.code),
              })}
        </div>
      </div>

      {cancellationCard}
    </div>
  );
}
