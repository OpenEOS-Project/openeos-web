'use client';

import { useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';

import { useDeployment } from '@/components/providers/setup-provider';
import { DialogCloseButton } from '@/components/shared/dialog-close-button';
import { ModalPanel } from '@/components/shared/modal-panel';
import {
  integrationAvailability,
  integrationDocsUrl,
  integrationHref,
  integrationMoreInfoUrl,
  integrationName,
  isIntegrationEnabled,
  type IntegrationDefinition,
} from '@/config/integrations';
import {
  useIntegrationErrorMessage,
  useIntegrationOrganization,
  useSetIntegrationEnabled,
} from '@/hooks/use-integrations';
import { Link } from '@/i18n/routing';
import { OPERATING_MODE_SETTINGS_HREF, selfHostedTseDocsUrl } from '@/lib/operating-mode';

import { IntegrationGallery } from './integration-gallery';
import { IntegrationLogo } from './integration-logo';
import { IntegrationStatusBadge } from './integration-status-badge';

interface IntegrationInfoDialogProps {
  integration: IntegrationDefinition;
  onClose: () => void;
}

/**
 * Infofenster einer Integration: was sie tut, was man dafür braucht, wo es
 * dokumentiert ist — und der Schalter. Eingerichtet wird hier bewusst nichts;
 * das passiert auf der eigenen Seite, die nach dem Einschalten in der
 * Seitenleiste auftaucht.
 */
export function IntegrationInfoDialog({ integration, onClose }: IntegrationInfoDialogProps) {
  const t = useTranslations('integrations');
  const locale = useLocale();
  const organization = useIntegrationOrganization();
  const settings = organization?.settings;
  const enabled = isIntegrationEnabled(settings, integration.id);
  const availability = integrationAvailability(integration, organization);
  const deactivateBlocked = enabled && !!integration.deactivateBlocked?.(organization);
  const toggle = useSetIntegrationEnabled();
  const errorMessage = useIntegrationErrorMessage();
  const panelRef = useRef<HTMLDivElement>(null);
  // Über eine Ref, damit der Effekt unten nur beim Öffnen läuft — sonst
  // spränge der Fokus bei jedem neuen onClose der Elternkomponente zurück.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const titleId = `integration-${integration.id}-title`;
  const docsUrl = integrationDocsUrl(integration, locale);
  // Eigene Installation: Texte ohne Versprechen des gehosteten Angebots,
  // Links in die Doku zum Selbstbetrieb.
  const selfHostedTexts = useDeployment().mode === 'selfhosted' ? integration.selfHosted : undefined;
  const longDescriptionKey = selfHostedTexts?.longDescriptionKey ?? integration.longDescriptionKey;
  const requirementKeys = selfHostedTexts?.requirementKeys ?? integration.requirementKeys;
  const moreInfoUrl = selfHostedTexts ? selfHostedTseDocsUrl(locale) : integrationMoreInfoUrl(integration, locale);
  const name = integrationName(integration, t);
  const { CatalogHint } = integration;

  // Escape schließt; der Fokus wandert ins Fenster und beim Schließen zurück
  // auf die Karte, von der aus es geöffnet wurde.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>('.modal__close')?.focus();

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div className="modal__overlay" onClick={onClose}>
      <ModalPanel titleId={titleId} className="modal__panel--lg integration-info">
        <div ref={panelRef} className="integration-info__inner">
          <div className="modal__head">
            <div className="integration-info__title">
              <IntegrationLogo name={name} color={integration.color} logo={integration.logo} />
              <div style={{ minWidth: 0 }}>
                <h2 id={titleId}>{name}</h2>
                <div className="integration-card__vendor">{t(integration.vendorKey)}</div>
              </div>
              <IntegrationStatusBadge
                availability={availability}
                enabled={enabled}
                setupState={integration.setupState?.(organization)}
              />
            </div>
            <DialogCloseButton onClick={onClose} />
          </div>

          <div className="modal__body integration-info__body">
            {CatalogHint && availability !== 'comingSoon' && <CatalogHint placement="dialog" onNavigate={onClose} />}

            <IntegrationGallery screenshots={integration.screenshots} />

            <section>
              <h3 className="integration-info__heading">{t('info.whatItDoes')}</h3>
              <p className="integration-info__text">
                {t.rich(longDescriptionKey, {
                  link: (chunks) =>
                    moreInfoUrl ? (
                      <a href={moreInfoUrl} target="_blank" rel="noopener noreferrer">
                        {chunks}
                      </a>
                    ) : (
                      chunks
                    ),
                })}
              </p>
            </section>

            {requirementKeys.length > 0 && (
              <section>
                <h3 className="integration-info__heading">{t('info.requirements')}</h3>
                <ul className="integration-info__list">
                  {requirementKeys.map((key) => (
                    <li key={key}>{t(key)}</li>
                  ))}
                </ul>
              </section>
            )}

            {docsUrl && (
              <a
                href={docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="integration-info__docs"
              >
                {t('info.docs')}
                <ExternalLink aria-hidden="true" />
              </a>
            )}

            {toggle.isError && (
              <div role="alert" className="integration-info__error">
                {errorMessage(toggle.error, t('errors.toggleFailed'))}
              </div>
            )}
          </div>

          <div className="modal__foot integration-info__foot">
            {availability === 'comingSoon' ? (
              <>
                <p className="integration-info__hint" data-testid="integration-coming-soon-hint">
                  {t(integration.comingSoonHintKey ?? 'info.comingSoonHint')}
                </p>
                <button type="button" className="btn btn--ghost" onClick={onClose}>
                  {t('actions.close')}
                </button>
              </>
            ) : enabled ? (
              <>
                <p className="integration-info__hint">
                  {deactivateBlocked && integration.deactivateBlockedKey
                    ? t(integration.deactivateBlockedKey)
                    : t('info.settingsKept')}
                </p>
                {!deactivateBlocked && (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => toggle.mutate({ id: integration.id, enabled: false })}
                    disabled={toggle.isPending}
                  >
                    {toggle.isPending ? t('actions.deactivating') : t('actions.deactivate')}
                  </button>
                )}
                <Link
                  href={integrationHref(integration.id) as never}
                  className="btn btn--primary"
                  onClick={onClose}
                >
                  {t('actions.configure')}
                </Link>
              </>
            ) : availability === 'countryMissing' ? (
              <>
                <p className="integration-info__hint" data-testid="integration-unavailable-hint">
                  {t('info.countryMissingHint')}
                </p>
                <button type="button" className="btn btn--ghost" onClick={onClose}>
                  {t('actions.close')}
                </button>
                <Link
                  href={OPERATING_MODE_SETTINGS_HREF}
                  className="btn btn--primary"
                  onClick={onClose}
                  data-testid="integration-set-country"
                >
                  {t('actions.setCountry')}
                </Link>
              </>
            ) : availability !== 'available' ? (
              <>
                <p className="integration-info__hint" data-testid="integration-unavailable-hint">
                  {availability === 'country'
                    ? t(integration.countryHintKey ?? 'info.notInCountryHint')
                    : selfHostedTexts?.serverUnavailableKey
                      ? t.rich(selfHostedTexts.serverUnavailableKey, {
                          link: (chunks) => (
                            <a href={selfHostedTseDocsUrl(locale)} target="_blank" rel="noopener noreferrer">
                              {chunks}
                            </a>
                          ),
                        })
                      : t(integration.serverUnavailableKey ?? 'info.notOnServerHint')}
                </p>
                <button type="button" className="btn btn--ghost" onClick={onClose}>
                  {t('actions.close')}
                </button>
              </>
            ) : (
              <>
                <p className="integration-info__hint">{t('info.activateHint')}</p>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => toggle.mutate({ id: integration.id, enabled: true })}
                  disabled={toggle.isPending}
                >
                  {toggle.isPending ? t('actions.activating') : t('actions.activate')}
                </button>
              </>
            )}
          </div>
        </div>
      </ModalPanel>
    </div>
  );
}
