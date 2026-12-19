'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { CircleCheck, MailX, RefreshCw, X } from 'lucide-react';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { Button } from '@/components/ui/buttons/button';
import { privacyApi } from '@/lib/api-client';
import {
  NEWSLETTER_TOPICS,
  highlightedTopic,
  subscribedTopics,
  type NewsletterSubscription,
  type NewsletterTopic,
} from '@/lib/newsletter';

type Status = 'loading' | 'ready' | 'success' | 'error';

/**
 * Abmeldelink aus Newsletter-Mails (Datenschutzerklärung 13.3): je Thema
 * oder alle auf einmal. Abgemeldet wird erst mit dem Klick – Linkprüfer
 * in Mailservern rufen Links auf und sollen niemanden abmelden. Mail-
 * programme mit „One-Click“ (RFC 8058) schicken direkt einen POST an die
 * API. `?topic=` hebt das Thema hervor, aus dem die Mail kam.
 */
export default function NewsletterUnsubscribePage() {
  const t = useTranslations('privacy.unsubscribe');
  const tN = useTranslations('newsletter');
  const apiErrorMessage = useApiErrorMessage();
  const params = useSearchParams();
  const token = params.get('token');
  const topicParam = params.get('topic');
  const [status, setStatus] = useState<Status>(token ? 'loading' : 'error');
  const [error, setError] = useState<string | null>(token ? null : t('missingToken'));
  const [subscription, setSubscription] = useState<NewsletterSubscription | null>(null);
  const [busy, setBusy] = useState<NewsletterTopic | 'all' | null>(null);
  const [lastRemoved, setLastRemoved] = useState<NewsletterTopic | 'all' | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    privacyApi
      .newsletterSubscription(token)
      .then((res) => {
        if (cancelled) return;
        setSubscription(res.data);
        setStatus('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(apiErrorMessage(err, t('error')));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const unsubscribe = async (which: NewsletterTopic | 'all') => {
    if (!token) return;
    setBusy(which);
    try {
      const res = await privacyApi.unsubscribeNewsletter(token, which === 'all' ? undefined : [which]);
      setSubscription((prev) => ({ kind: prev?.kind ?? 'account', topics: res.data.topics }));
      setLastRemoved(which);
      setStatus('success');
    } catch (err) {
      setError(apiErrorMessage(err, t('error')));
      setStatus('error');
    } finally {
      setBusy(null);
    }
  };

  const remaining = subscribedTopics(subscription);
  const highlight = highlightedTopic(topicParam, subscription);
  const resubscribe = subscription?.kind === 'subscriber' ? t('resubscribeWebsite') : t('resubscribeAccount');

  if (status === 'error') {
    return (
      <div data-testid="unsubscribe-error">
        <div className="mb-6 flex justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-error-secondary">
            <X className="h-6 w-6 text-error-primary" />
          </div>
        </div>
        <h1 className="mb-2 text-center text-2xl font-semibold text-primary">{t('errorTitle')}</h1>
        <p className="mb-2 text-center text-sm text-tertiary">{error}</p>
        <p className="mb-6 text-center text-sm text-tertiary">{t('errorHint')}</p>
      </div>
    );
  }

  if (status === 'loading') {
    return (
      <div className="flex justify-center py-6 text-sm text-tertiary" data-testid="unsubscribe-loading">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
        {t('loading')}
      </div>
    );
  }

  if (status === 'success') {
    const topicDone = lastRemoved && lastRemoved !== 'all' && remaining.length > 0;
    return (
      <div data-testid="unsubscribe-success">
        <div className="mb-6 flex justify-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success-secondary">
            <CircleCheck className="h-6 w-6 text-success-primary" />
          </div>
        </div>
        <h1 className="mb-2 text-center text-2xl font-semibold text-primary">{t('successTitle')}</h1>
        <p className="mb-2 text-center text-sm text-tertiary">
          {topicDone
            ? t('successTopic', { topic: tN(`topics.${lastRemoved}.label`) })
            : t('successMessage')}
        </p>
        <p className="mb-6 text-center text-sm text-tertiary">{resubscribe}</p>
        {topicDone && (
          <Button className="mb-3 w-full" color="secondary" onClick={() => setStatus('ready')}>
            {t('more')}
          </Button>
        )}
        {subscription?.kind !== 'subscriber' && (
          <Link href="/login">
            <Button className="w-full" color="secondary">
              {t('toLogin')}
            </Button>
          </Link>
        )}
      </div>
    );
  }

  return (
    <div data-testid="unsubscribe-confirm">
      <div className="mb-6 flex justify-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-secondary">
          <MailX className="h-6 w-6 text-brand-primary" />
        </div>
      </div>
      <h1 className="mb-2 text-center text-2xl font-semibold text-primary">{t('title')}</h1>
      <p className="mb-6 text-center text-sm text-tertiary">{t('text')}</p>

      {remaining.length === 0 ? (
        <p className="mb-6 text-center text-sm text-tertiary" data-testid="unsubscribe-nothing">
          {t('nothingLeft')}
        </p>
      ) : (
        <>
          <ul className="mb-6 flex flex-col gap-3">
            {NEWSLETTER_TOPICS.map((topic) => {
              const subscribed = remaining.includes(topic);
              const isHighlighted = highlight === topic;
              return (
                <li
                  key={topic}
                  data-testid={`unsubscribe-topic-${topic}`}
                  className={[
                    'flex items-center justify-between gap-3 rounded-lg border p-3',
                    isHighlighted ? 'border-brand bg-brand-primary' : 'border-secondary',
                  ].join(' ')}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-primary">{tN(`topics.${topic}.label`)}</p>
                    <p className="text-xs text-tertiary">
                      {isHighlighted ? t('fromLink') : subscribed ? t('subscribed') : t('notSubscribed')}
                    </p>
                  </div>
                  {subscribed && (
                    <Button
                      size="sm"
                      color={isHighlighted ? 'primary' : 'secondary'}
                      onClick={() => unsubscribe(topic)}
                      isDisabled={busy !== null}
                      data-testid={`unsubscribe-topic-${topic}-button`}
                    >
                      {busy === topic ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
                      {t('confirm')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <Button
            className="w-full"
            color={highlight ? 'secondary' : 'primary'}
            onClick={() => unsubscribe('all')}
            isDisabled={busy !== null}
            data-testid="unsubscribe-all"
          >
            {busy === 'all' ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
            {t('confirmAll')}
          </Button>
        </>
      )}
    </div>
  );
}
