import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { ModuleGuard } from '@/components/shared/module-guard';

import { QrPrintSheet } from './qr-print-sheet';
import '@/styles/qr-codes.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitles');
  return { title: t('tableQrPrint') };
}

/** Druckbogen mit Tischkarten (A4, vier Karten je Seite). */
export default function TableQrPrintPage() {
  return (
    <ModuleGuard requiredPermission="events">
      <QrPrintSheet />
    </ModuleGuard>
  );
}
