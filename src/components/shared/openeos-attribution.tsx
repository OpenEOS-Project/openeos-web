'use client';

import { useTranslations } from 'next-intl';

import { attributionUrl } from '@/lib/openeos-attribution';

interface OpenEosAttributionProps {
  /** Mit Wert ein Link auf openeos.de (`?utm_source=<wert>`), sonst nur Text. */
  utmSource?: string;
  className?: string;
}

/** „Kasse: OpenEOS · openeos.de“ — klein, gedämpft, ganz unten. */
export function OpenEosAttribution({ utmSource, className }: OpenEosAttributionProps) {
  const t = useTranslations('openeosAttribution');
  if (!utmSource) {
    return (
      <p className={className} data-testid="openeos-attribution">
        {t('line')}
      </p>
    );
  }
  return (
    <p className={className} data-testid="openeos-attribution">
      <a href={attributionUrl(utmSource)} target="_blank" rel="noopener" title={t('title')}>
        {t('line')}
      </a>
    </p>
  );
}
