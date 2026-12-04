'use client';

import { useTranslations } from 'next-intl';

import { formatCurrency } from '@/utils/format';
import { monthCapRows, monthLabel, type CappedPrice } from '@/utils/monthly-cap';

interface MonthlyCapBreakdownProps {
  price: CappedPrice;
  locale: string;
  /** Mit dem Satz „Höchstens … pro Kalendermonat“ darunter. */
  showRule?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Monatsdeckel je Kalendermonat, z. B. „Dezember: 12 Tage → 149,00 €
 * (Monatsdeckel)“. Nichts, wenn die API keinen Deckel liefert.
 */
export function MonthlyCapBreakdown({ price, locale, showRule = true, className, style }: MonthlyCapBreakdownProps) {
  const t = useTranslations('events.checkout.cap');
  const rows = monthCapRows(price);
  if (rows.length === 0) return null;
  const years = new Set(rows.map((row) => row.month.slice(0, 4)));
  const label = (month: string) => {
    const full = monthLabel(month, locale);
    // Nur ein Jahr: „Dezember“ genügt.
    return years.size === 1 ? full.replace(/\s*\d{4}$/, '') : full;
  };
  const key = {
    full: 'row',
    capped: 'rowCapped',
    shared: 'rowShared',
    free: 'rowFree',
  } as const;

  return (
    <div className={className} style={style} data-testid="monthly-cap-breakdown">
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {rows.map((row) => (
          <li key={row.month} data-month={row.month} data-state={row.state}>
            {t(key[row.state], {
              month: label(row.month),
              days: row.days,
              amount: formatCurrency(row.charged, locale),
              paid: formatCurrency(row.paidElsewhere, locale),
            })}
          </li>
        ))}
      </ul>
      {showRule && (
        <div style={{ marginTop: 2 }}>{t('rule', { cap: formatCurrency(price.monthlyCap ?? 0, locale) })}</div>
      )}
    </div>
  );
}
