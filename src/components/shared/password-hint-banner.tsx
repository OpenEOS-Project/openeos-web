'use client';

import { useTranslations } from 'next-intl';

import { NoticeBanner } from '@/components/shared/operating-mode-notices';
import { Link } from '@/i18n/routing';
import { authApi } from '@/lib/api-client';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Wer ein unbestätigtes Konto zuerst über einen Anmeldelink öffnet, verliert
 * das bei der Registrierung gewählte Passwort (es könnte von jemand anderem
 * stammen). Die API meldet das als `passwordHint`, bis ein neues Passwort
 * festgelegt oder der Hinweis weggeklickt ist.
 */
export function PasswordHintBanner() {
  const t = useTranslations('passwordHint');
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  if (!user?.passwordHint) return null;

  const dismiss = () => {
    setUser({ ...user, passwordHint: false });
    // Scheitert das Merken, kommt der Hinweis beim nächsten Laden wieder.
    authApi.dismissPasswordHint().catch(() => undefined);
  };

  return (
    <div style={{ marginBottom: 20 }}>
      <NoticeBanner tone="info" title={t('title')} testId="password-hint" onDismiss={dismiss}>
        <p className="mode-notice__p">{t('text')}</p>
        <p className="mode-notice__p">
          <Link href="/settings?tab=account" className="notice-link">
            {t('link')}
          </Link>
        </p>
      </NoticeBanner>
    </div>
  );
}
