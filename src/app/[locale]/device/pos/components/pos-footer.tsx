'use client';

import { useTranslations } from 'next-intl';

import { useDeployment } from '@/components/providers/setup-provider';
import { useLegalVersions } from '@/hooks/use-legal';
import { useReleaseVersion } from '@/hooks/use-release-version';
import { shownVersion, versionTag } from '@/lib/release';
import { APP_VERSION } from '@/lib/version';

/**
 * Fußzeile der Kasse: © LUXCODE, Version, Impressum und Datenschutz der
 * Plattform (eigene Installationen ohne Rechtstexte zeigen keine Links).
 * Tablet quer und Desktop: eine leise Zeile unter der Kasse; Telefon und
 * Tablet hochkant: am Ende der Seite über der Warenkorb-Leiste.
 */
export function PosFooter() {
  const t = useTranslations('legal.links');
  const { versions, pageUrl, isLoaded } = useLegalVersions();
  // Eigene Installation: nur Links, die die API ausdrücklich nennt — nicht
  // den Rückfall auf openeos.de (solange die Antwort fehlt oder scheitert).
  const selfHosted = useDeployment().mode === 'selfhosted';
  const showLinks = versions.enabled && (isLoaded || !selfHosted);
  // Wie die Seitenleiste: Datumskennung des Builds, sonst der neueste
  // Stand aus dem Changelog, sonst die Build-Nummer.
  const versionLabel = versionTag(shownVersion(APP_VERSION, useReleaseVersion()));

  return (
    <footer className="pos-foot">
      <span className="pos-foot__group">
        <span>&copy; {new Date().getFullYear()} LUXCODE by Lukas Lukic-Spitznagel</span>
        <span title={`Build ${APP_VERSION}`}>OpenEOS {versionLabel}</span>
      </span>
      {showLinks && (
        <nav className="pos-foot__group" aria-label={t('label')}>
          <a href={pageUrl('imprint')} target="_blank" rel="noopener noreferrer">
            {t('imprint')}
          </a>
          <a href={pageUrl('privacy')} target="_blank" rel="noopener noreferrer">
            {t('privacy')}
          </a>
        </nav>
      )}
    </footer>
  );
}
