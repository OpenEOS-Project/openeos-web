'use client';

import { useTranslations } from 'next-intl';

import { usePromoOffer } from '@/hooks/use-promo';

/** Hinweis über dem Formular, wenn der Code gerade einlösbar ist. */
export function PromoNote({ code }: { code: string }) {
  const t = useTranslations('promo');
  const offer = usePromoOffer(code).data?.offer;
  if (!offer) return null;
  return (
    <p className="auth-hint" data-testid="register-promo">
      <strong>
        {t('title', { percent: offer.percent, months: offer.durationMonths })} ({offer.partnerName}).
      </strong>{' '}
      {t('registerNote')}
    </p>
  );
}
