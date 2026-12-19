'use client';

import { useLocale, useTranslations } from 'next-intl';

import '@/styles/assistant.css';
import { Button } from '@openeos/ui';
import { Lightbulb } from 'lucide-react';

import { toast } from '@/components/shared/toast';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useAssistantStatus, useSetAssistantEnabled } from '@/hooks/use-assistant';
import { useLegalVersions } from '@/hooks/use-legal';
import { usePermissions } from '@/hooks/use-permissions';

import { assistantEnableOffer, privacyUrl } from '@/lib/assistant';

import { useAuthStore } from '@/stores/auth-store';

/** Wo der Hinweis steht: Produktliste, Import-Dialog, Produktformular (Icons). */
export type AssistantEnablePlace = 'products' | 'import' | 'icons';

/**
 * Assistent-Funktionen dort einschalten, wo man sie braucht (Opt-in bleibt:
 * aus, bis ein Admin sie einschaltet). Erscheint nur, wenn der Server einen
 * Anbieter hat und die Funktionen für die Organisation aus sind.
 *
 * Admins schalten mit einem Klick ein — derselbe Aufruf wie der Schalter in
 * Einstellungen → Assistent (mit Eintrag im Protokoll); daneben ein Satz,
 * was mit den Daten passiert, und der Link auf die Datenschutzerklärung.
 * Andere Mitglieder sehen die Bitte, eine Admin-Person zu fragen.
 */
export function AssistantEnablePrompt({ place }: { place: AssistantEnablePlace }) {
  const t = useTranslations('settings.organizationAssistant');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const { versions: legalVersions } = useLegalVersions();
  const apiErrorMessage = useApiErrorMessage();
  const { isAdmin } = usePermissions();
  const organizationId = useAuthStore((s) => s.currentOrganization?.organizationId ?? '');
  const { data: status } = useAssistantStatus(organizationId || undefined);
  const setEnabled = useSetAssistantEnabled(organizationId);

  if (!assistantEnableOffer(status)) return null;

  const enable = () => {
    setEnabled.mutate(true, {
      onSuccess: () => toast.success(t('savedOn')),
      onError: (error) => toast.error(apiErrorMessage(error, tCommon('error'))),
    });
  };

  const privacy = t.rich('enablePrompt.privacy', {
    link: (chunks) => (
      <a
        href={privacyUrl(locale, legalVersions.documents.privacy.url)}
        target="_blank"
        rel="noopener noreferrer"
        className="notice-link"
      >
        {chunks}
      </a>
    ),
  });

  return (
    <div
      className={`assistant-enable assistant-enable--${place}`}
      data-testid={`assistant-enable-${place}`}
      role="group"
      aria-label={t('enablePrompt.label')}
    >
      {place === 'import' && (
        <span className="assistant-enable__icon" aria-hidden>
          <Lightbulb size={18} />
        </span>
      )}
      <div className="assistant-enable__body">
        {place === 'import' && (
          <b className="assistant-enable__title">{t('enablePrompt.import.title')}</b>
        )}
        <p className="assistant-enable__text">
          {t(`enablePrompt.${place}.text`)} {isAdmin ? privacy : null}
        </p>
        {isAdmin ? (
          <div className="assistant-enable__actions">
            <Button
              variant={place === 'import' ? 'primary' : 'secondary'}
              size="sm"
              disabled={setEnabled.isPending}
              onClick={enable}
              data-testid={`assistant-enable-${place}-button`}
            >
              {setEnabled.isPending ? t('enablePrompt.enabling') : t('enablePrompt.button')}
            </Button>
          </div>
        ) : (
          <p className="assistant-enable__text assistant-enable__muted">
            {t('enablePrompt.askAdmin')}
          </p>
        )}
      </div>
    </div>
  );
}
