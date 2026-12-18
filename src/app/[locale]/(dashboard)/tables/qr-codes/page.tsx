import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { ModuleGuard } from '@/components/shared/module-guard';
import { Link } from '@/i18n/routing';

import { QrCodesContainer } from './components/qr-codes-container';
import '@/styles/qr-codes.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitles');
  return { title: t('tableQr') };
}

/**
 * Tisch-QR-Codes: Codes je Tisch anlegen, als Bild herunterladen und als
 * Druckbogen mit Tischkarten ausgeben. Gleiches Recht wie die Tische.
 */
export default async function TableQrCodesPage() {
  const t = await getTranslations('tableQr');

  return (
    <ModuleGuard requiredPermission="events">
      <div className="app-page-head">
        <div className="app-page-head__copy">
          <Link href="/tables" className="qr-codes__back">
            ← {t('back')}
          </Link>
          <h1 className="app-page-head__title">{t('title')}</h1>
          <p className="app-page-head__sub">{t('subtitle')}</p>
        </div>
      </div>
      <QrCodesContainer />
    </ModuleGuard>
  );
}
