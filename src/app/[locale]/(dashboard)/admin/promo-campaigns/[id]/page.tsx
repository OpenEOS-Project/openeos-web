import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { SuperAdminGuard } from '@/components/shared/super-admin-guard';

import { PromoRedemptionsContainer } from '../components/promo-redemptions-container';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.promo.redemptions');
  return { title: t('title') };
}

export default async function PromoRedemptionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <SuperAdminGuard>
      <PromoRedemptionsContainer campaignId={id} />
    </SuperAdminGuard>
  );
}
