'use client';

import { useTranslations } from 'next-intl';

import '@/styles/demo-event.css';

/** „Demo“-Kennzeichen überall, wo die Demo-Veranstaltung steht. */
export function DemoBadge({ className }: { className?: string }) {
  const t = useTranslations('demoEvent');
  return <span className={`demo-badge${className ? ` ${className}` : ''}`}>{t('badge')}</span>;
}
