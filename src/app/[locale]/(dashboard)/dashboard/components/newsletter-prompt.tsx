'use client';

import { useState } from 'react';

import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';

import { Link } from '@/i18n/routing';
import { Checkbox, Icon } from '@openeos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useLegalReacceptance } from '@/components/legal/legal-reacceptance-dialog';
import { NEWSLETTER_QUERY_KEY } from '@/components/privacy/newsletter-card';
import { useDeployment } from '@/components/providers/setup-provider';
import { toast } from '@/components/shared/toast';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';

import { privacyApi } from '@/lib/api-client';
import {
  NEWSLETTER_TOPICS,
  type NewsletterStatus,
  type NewsletterTopic,
  promptBody,
  shouldShowNewsletterPrompt,
} from '@/lib/newsletter';

import { useAuthStore } from '@/stores/auth-store';
import { useDeviceStore } from '@/stores/device-store';

/**
 * Einmaliger, freundlicher Hinweis im Dashboard für Konten, die zum
 * Newsletter nie gefragt wurden. Eine Karte zwischen den anderen
 * Dashboard-Hinweisen statt eines Dialogs: Sie unterbricht nichts und
 * lässt sich übersehen. Alle Themen sind ungehakt; „Nicht jetzt“ und das
 * X merken sich die Antwort, danach kommt der Hinweis nie wieder.
 */
export function NewsletterPrompt() {
  const t = useTranslations('newsletter');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const deployment = useDeployment();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isPairedDevice = useDeviceStore((s) => !!s.deviceToken);
  const { open: legalPending } = useLegalReacceptance();
  const [closed, setClosed] = useState(false);
  const [selected, setSelected] = useState<NewsletterTopic[]>([]);
  const [hint, setHint] = useState(false);

  const selfHosted = deployment.mode === 'selfhosted';
  const { data: status } = useQuery({
    queryKey: NEWSLETTER_QUERY_KEY,
    queryFn: async () => (await privacyApi.newsletter()).data,
    enabled: isAuthenticated && !selfHosted && !isPairedDevice,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const done = (data: NewsletterStatus) => {
    queryClient.setQueryData(NEWSLETTER_QUERY_KEY, data);
  };
  const save = useMutation({
    mutationFn: async (topics: NewsletterTopic[]) => {
      const body = promptBody(topics);
      return body ? (await privacyApi.setNewsletter(body)).data : null;
    },
    onSuccess: (data) => {
      setClosed(true);
      if (data) done(data);
      toast.success(t('prompt.saved'));
    },
    onError: (err) => toast.error(apiErrorMessage(err, tCommon('error'))),
  });
  const dismiss = useMutation({
    mutationFn: async () => (await privacyApi.dismissNewsletterPrompt()).data,
    onSuccess: done,
    // Weggeklickt bleibt weggeklickt — auch wenn das Merken scheitert,
    // fragt die Karte in dieser Sitzung nicht noch einmal.
    onError: () => undefined,
  });

  const visible = shouldShowNewsletterPrompt({
    status,
    pathname,
    isAuthenticated,
    isPairedDevice,
    selfHosted,
    legalPending,
    closed,
  });
  if (!visible) return null;

  const notNow = () => {
    setClosed(true);
    dismiss.mutate();
  };
  const submit = () => {
    if (selected.length === 0) {
      setHint(true);
      return;
    }
    save.mutate(selected);
  };
  const toggle = (topic: NewsletterTopic, on: boolean) => {
    setHint(false);
    setSelected((prev) => NEWSLETTER_TOPICS.filter((x) => (x === topic ? on : prev.includes(x))));
  };
  const busy = save.isPending || dismiss.isPending;

  return (
    <section
      className="app-card newsletter-prompt"
      data-testid="newsletter-prompt"
      aria-labelledby="newsletter-prompt-title"
    >
      <div className="app-card__head">
        <div>
          <h2 id="newsletter-prompt-title" className="app-card__title">
            {t('prompt.title')}
          </h2>
          <p className="app-card__sub">{t('prompt.text')}</p>
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={notNow}
          aria-label={t('prompt.close')}
          data-testid="newsletter-prompt-close"
          disabled={busy}
        >
          <Icon name="x" size={14} />
        </button>
      </div>

      <div className="app-card__body">
        <div
          className="newsletter-prompt__topics"
          role="group"
          aria-labelledby="newsletter-prompt-title"
        >
          {NEWSLETTER_TOPICS.map((topic) => (
            <Checkbox
              key={topic}
              name={`newsletter-prompt-${topic}`}
              checked={selected.includes(topic)}
              onChange={(e) => toggle(topic, e.target.checked)}
              disabled={busy}
            >
              <span className="newsletter-prompt__label">
                <b>{t(`topics.${topic}.label`)}</b>
                <span className="newsletter-prompt__hint">{t(`topics.${topic}.hint`)}</span>
              </span>
            </Checkbox>
          ))}
        </div>

        <p className="newsletter-prompt__note">
          {t('prompt.serviceMails')}{' '}
          <Link href="/settings?tab=notifications" className="notice-link">
            {t('prompt.settingsHint')}
          </Link>
        </p>
        {hint && (
          <p className="newsletter-prompt__note" role="alert" data-testid="newsletter-prompt-pick">
            {t('prompt.pickOne')}
          </p>
        )}

        <div className="newsletter-prompt__actions">
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={submit}
            disabled={busy}
            data-testid="newsletter-prompt-save"
          >
            {t('prompt.save')}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={notNow}
            disabled={busy}
            data-testid="newsletter-prompt-dismiss"
          >
            {t('prompt.notNow')}
          </button>
        </div>
      </div>
    </section>
  );
}
