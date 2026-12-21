'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, TabletSmartphone, Tv } from 'lucide-react';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { Link } from '@/i18n/routing';
import { safeRedirectPath } from '@/lib/safe-redirect';
import { apiClient, authApi } from '@/lib/api-client';
import { useAuthStore } from '@/stores/auth-store';
import { ApiException } from '@/types/api';
import { isTwoFactorRequired } from '@/types/auth';
import { useDeployment } from '@/components/providers/setup-provider';
import { SourceCodeLink } from '@/components/shared/source-code-link';
import { PlatformLegalLinks } from '@/components/legal/platform-legal-links';

export function LoginForm() {
  const t = useTranslations('auth.login');
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  /* Anmeldung abgelehnt. Die API nennt keinen Grund, deshalb steht unter der
     Meldung immer derselbe Hinweis samt Weg zum Anmeldelink. */
  const [refused, setRefused] = useState(false);
  /* Zwei Wege ins Konto. Der Link steht vorn: er verlangt nichts, was man
     vergessen haben kann. Das Passwort bleibt einen Klick entfernt, denn
     jedes bestehende Konto hat eines. */
  /* Ohne Mailversand kommt der Anmeldelink nie an, und eigenstaendig ist
     ein Mailserver nicht vorausgesetzt. Dort startet die Maske deshalb
     beim Passwort. */
  const deployment = useDeployment();
  // Ohne Mailversand (`EMAIL_ENABLED=false`) kein Anmeldelink und kein
  // „Passwort vergessen?“; ältere Server melden es nicht (dann wie bisher).
  const emailEnabled = deployment.emailEnabled !== false;
  const [modus, setModus] = useState<'password' | 'link'>(
    deployment.multiTenant && emailEnabled ? 'link' : 'password',
  );
  const [linkStatus, setLinkStatus] = useState<'idle' | 'sending' | 'sent'>('idle');

  const {
    setUser,
    setOrganizations,
    isAuthenticated,
    isLoading: isAuthLoading,
  } = useAuthStore();

  const redirectUrl = safeRedirectPath(searchParams.get('redirect'));
  const prefillEmail = searchParams.get('email') || '';

  useEffect(() => {
    if (prefillEmail) setEmail(prefillEmail);
  }, [prefillEmail]);

  useEffect(() => {
    if (!isAuthLoading && isAuthenticated) {
      router.replace(redirectUrl);
    }
  }, [isAuthLoading, isAuthenticated, router, redirectUrl]);

  async function sendLink() {
    setLinkStatus('sending');
    setError(null);
    setRefused(false);
    try {
      await authApi.requestMagicLink(email);
    } finally {
      /* Auch bei einem Fehler "gesendet" melden: der Server antwortet
         bewusst gleich, egal ob es das Konto gibt. Eine abweichende
         Anzeige hier machte die Auskunft wieder auf. */
      setLinkStatus('sent');
    }
  }

  function onSubmitLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void sendLink();
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setRefused(false);

    try {
      /* Ob der zweite Faktor entfällt, entscheidet die API allein am
         httpOnly-Cookie eines vertrauten Geräts (credentials: 'include'). */
      const response = await authApi.login({ email, password });

      if (isTwoFactorRequired(response.data)) {
        const params = new URLSearchParams({
          token: response.data.twoFactorToken,
          method: response.data.twoFactorMethod,
        });
        router.push(`/2fa-verify?${params.toString()}`);
        return;
      }

      apiClient.setAccessToken(response.data.accessToken);
      setUser(response.data.user);
      setOrganizations(response.data.user.userOrganizations || []);

      window.location.href = redirectUrl;
    } catch (err) {
      /* Aeltere API-Versionen nennen je nach Konto andere Codes (401/403);
         die Anzeige ist in jedem Fall dieselbe. */
      if (err instanceof ApiException && (err.status === 401 || err.status === 403)) {
        setError(t(emailEnabled ? 'errors.refused' : 'errors.refusedNoEmail'));
        setRefused(true);
      } else {
        setError(apiErrorMessage(err, t('errors.generic')));
      }
    } finally {
      setIsLoading(false);
    }
  }

  const titleParts = t('title').split(' ');
  const titleHead = titleParts.slice(0, -1).join(' ');
  const titleTail = titleParts.slice(-1)[0];

  return (
    <div className="auth-form">
      <h1 className="auth-form__title">
        <span>{titleHead}</span> <span className="u-accent">{titleTail}</span>
      </h1>
      <p className="auth-form__sub">{t('subtitle')}</p>

      {error && <div className="auth-form__error" role="alert">{error}</div>}
      {refused && (
        <div className="auth-form__resend">
          <p className="auth-hint">
            {t(emailEnabled ? 'refusedHint' : 'refusedHintNoEmail')}
          </p>
          {emailEnabled && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setModus('link');
                if (email) void sendLink();
                else {
                  setError(null);
                  setRefused(false);
                }
              }}
            >
              <span>{t('magicLink.submit')}</span>
            </button>
          )}
        </div>
      )}

      {/* Die Schlüssel an den beiden Formularen trennen sie für React.
          Ohne sie stehen beide an derselben Stelle im Baum, und React
          verwendet dieselben DOM-Knoten weiter: Beim Umschalten wurde aus
          dem gerade angeklickten `type="button"` ein `type="submit"`,
          woraufhin der Browser das Formular mit leeren Feldern abschickte
          und ein „Unauthorized" erschien. */}
      {modus === 'link' ? (
        <form key="anmeldung-link" className="auth-form__body" onSubmit={onSubmitLink} noValidate>
          <label className="auth-field">
            <span>{t('email')}</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder={t('emailPlaceholder')}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setLinkStatus('idle');
              }}
            />
          </label>

          {linkStatus === 'sent' ? (
            <p className="auth-hint">{t('magicLink.sent')}</p>
          ) : (
            <p className="auth-hint">{t('magicLink.explain')}</p>
          )}

          <button
            type="submit"
            className="btn btn--primary btn--block btn--lg"
            disabled={linkStatus === 'sending' || !email}
          >
            <span>{linkStatus === 'sending' ? '…' : t('magicLink.submit')}</span>
            <ArrowRight />
          </button>

          <button
            type="button"
            className="auth-form__forgot auth-form__link-btn"
            onClick={() => {
              setModus('password');
              setLinkStatus('idle');
            }}
          >
            {t('magicLink.usePassword')}
          </button>
        </form>
      ) : (
      <form key="anmeldung-passwort" className="auth-form__body" onSubmit={onSubmit} noValidate>
        <label className="auth-field">
          <span>{t('email')}</span>
          <input
            type="email"
            required
            autoComplete="email"
            placeholder={t('emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <label className="auth-field">
          <span>{t('password')}</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            placeholder={t('passwordPlaceholder')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        <div className="auth-form__row">
          <label className="auth-check">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span>{t('rememberMe')}</span>
          </label>
          {emailEnabled && (
            <Link href="/forgot-password" className="auth-form__forgot">
              {t('forgotPassword')}
            </Link>
          )}
        </div>

        <button
          type="submit"
          className="btn btn--primary btn--block btn--lg"
          disabled={isLoading}
        >
          <span>{isLoading ? '…' : t('submit')}</span>
          <ArrowRight />
        </button>

        {emailEnabled && (
          <button
            type="button"
            className="auth-form__forgot auth-form__link-btn"
            onClick={() => {
              setModus('link');
              setError(null);
              setRefused(false);
            }}
          >
            {t('magicLink.useLink')}
          </button>
        )}
      </form>
      )}

      {/* Eigenstaendig ist die Selbstregistrierung abgeschaltet (die API
          antwortet mit 403) — Konten legt die Mitgliederverwaltung an. Der
          Hinweis fuehrte sonst auf eine Seite, die nur absagen kann. */}
      {deployment.multiTenant && (
        <p className="auth-form__alt">
          {t('noAccount')}{' '}
          <Link href="/register" className="auth-form__alt-link">
            {t('register')} →
          </Link>
        </p>
      )}

      <div className="auth-form__devices">
        {/* Beide Wege führen zur Kopplung per Code: das Gerät zeigt eine
            Zahl, verknüpft wird sie in einem angemeldeten Konto. Der Typ
            entscheidet nur, wohin es danach geht. */}
        <Link href="/device/pair?type=pos" className="auth-form__device">
          <TabletSmartphone />
          <span>{t('deviceMode')}</span>
        </Link>
        <Link href="/device/pair?type=display" className="auth-form__device">
          <Tv />
          <span>{t('displayMode')}</span>
        </Link>
      </div>

      <SourceCodeLink className="auth-form__source" iconSize={13} />
      <PlatformLegalLinks />
    </div>
  );
}
