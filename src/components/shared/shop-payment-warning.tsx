'use client';

import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';

import { Link } from '@/i18n/routing';
import { useWidestOperatingMode } from '@/hooks/use-operating-mode';
import type { OperatingMode } from '@/lib/operating-mode';
import { shouldWarnShopPayment } from '@/lib/shop-payment';
import { useAuthStore } from '@/stores/auth-store';
import type { OrganizationSettings } from '@/types/organization';

type ShopPaymentWarningContext = 'shop' | 'tableQr';

/**
 * Warnt am Shop-Schalter und bei den Tisch-QR-Codes, solange SumUp nicht
 * eingeschaltet und eingerichtet ist: Gäste bezahlen dort nur online mit
 * SumUp, ohne zeigt der Shop „Online-Bestellung ist gerade nicht möglich“.
 * Nicht in „Nur Bons“ (dort gibt es keine Online-Bestellungen).
 */
export function ShopPaymentWarning({
  context,
  operatingMode,
}: {
  context: ShopPaymentWarningContext;
  /** Betriebsart der Veranstaltung; ohne Angabe zählt, was insgesamt möglich ist. */
  operatingMode?: OperatingMode;
}) {
  const t = useTranslations('shopPaymentWarning');
  const widest = useWidestOperatingMode({ upcomingOnly: true }).mode;
  const organization = useAuthStore((s) => s.currentOrganization?.organization);

  if (
    !shouldWarnShopPayment(
      organization
        ? { ...organization, operatingMode: operatingMode ?? widest, settings: organization.settings as Partial<OrganizationSettings> | undefined }
        : null,
    )
  ) {
    return null;
  }

  return (
    <div className="legal-warning" role="status" data-testid={`shop-payment-warning-${context}`}>
      <p className="legal-warning__title">
        <TriangleAlert aria-hidden="true" />
        {t('title')}
      </p>
      <p className="legal-warning__text">{t(context)}</p>
      <div className="legal-warning__actions">
        <Link href="/integrations" className="btn btn--ghost btn--control">
          {t('action')}
        </Link>
      </div>
    </div>
  );
}
