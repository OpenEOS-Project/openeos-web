import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { SuperAdminGuard } from '@/components/shared/super-admin-guard';

import { PromoCampaignsContainer } from './components/promo-campaigns-container';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin.promo');
  return { title: t('title') };
}

export default async function PromoCampaignsPage() {
  const t = await getTranslations('admin.promo');
  return (
    <SuperAdminGuard>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div className="app-page-head">
          <div className="app-page-head__copy">
            <h1 className="app-page-head__title">{t('title')}</h1>
            <p className="app-page-head__sub">{t('description')}</p>
          </div>
        </div>
        <PromoCampaignsContainer />
      </div>
    </SuperAdminGuard>
  );
}
