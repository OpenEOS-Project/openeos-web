'use client';

import { useTranslations } from 'next-intl';
import { Banner, Icon } from '@openeos/ui';

import { useLocaleFormat } from '@/hooks/use-locale-format';
import { activeDiscountOf } from '@/lib/promo';
import { useAuthStore } from '@/stores/auth-store';

/** Laufender Rabatt der Organisation mit Enddatum, sonst nichts. */
export function OrganizationDiscountNote() {
  const t = useTranslations('invoices.discount');
  const { formatDate } = useLocaleFormat();
  const organization = useAuthStore((state) => state.currentOrganization?.organization);
  const discount = activeDiscountOf(organization);
  if (!discount) return null;

  return (
    <div data-testid="organization-discount">
      <Banner tone="info" icon={<Icon name="info" />}>
        {discount.validUntil
          ? t('until', { percent: discount.percent, date: formatDate(discount.validUntil) })
          : t('unlimited', { percent: discount.percent })}
      </Banner>
    </div>
  );
}
