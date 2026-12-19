import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { TseIntegration } from '@/components/integrations/tse-integration';

import { TsePageGuard } from './components/tse-page-guard';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('integrations.tse');
  return { title: t('name') };
}

/**
 * Seite „Cloud-TSE“ mit eigenem Eintrag in der Seitenleiste (neben
 * „Rechtliches“). Bis 2026-12-19 lag sie als Integration im Katalog
 * (/integrations/tse, leitet hierher um). Einen Schalter gibt es nicht
 * mehr: die TSE kommt mit dem Kauf einer Veranstaltung „Mit Cloud-TSE“,
 * abgeschaltet wird sie über die Gefahrenzone.
 */
export default async function TsePage() {
  const t = await getTranslations('integrations.tse');

  return (
    <TsePageGuard>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div className="app-page-head">
          <div className="app-page-head__copy">
            <h1 className="app-page-head__title">{t('name')}</h1>
            <p className="app-page-head__sub">{t('pageSubtitle')}</p>
          </div>
        </div>

        <TseIntegration />
      </div>
    </TsePageGuard>
  );
}
