import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { AdminGuard } from '@/components/shared/admin-guard';

import { KassenmeldungView } from '../components/kassenmeldung-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('legal.kassenmeldung');
  return { title: t('title') };
}

/** Nur für Admins: Kassenmeldung (§ 146a Abs. 4 AO). */
export default function LegalKassenmeldungPage() {
  return (
    <AdminGuard>
      <KassenmeldungView />
    </AdminGuard>
  );
}
