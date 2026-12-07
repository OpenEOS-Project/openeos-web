'use client';

import { useTranslations } from 'next-intl';

import '@/styles/legal.css';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { useAdminTaxOfficeNotifications } from '@/hooks/use-tax-office-notifications';

/** Super-Admin: alle nicht übermittelten Kassenmeldungen mit Frist und Fehler. */
export function AdminKassenmeldungList() {
  const t = useTranslations('legal.kassenmeldung');
  const tCommon = useTranslations('common');
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate } = useLocaleFormat();
  const { data, isLoading, error } = useAdminTaxOfficeNotifications();

  if (isLoading) return <div className="app-card">{tCommon('loading')}</div>;
  if (error || !data) {
    return (
      <div className="app-card">
        <p className="auth-form__error">{apiErrorMessage(error, t('loadFailed'))}</p>
      </div>
    );
  }
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      data-testid="admin-kassenmeldung"
    >
      <section className="app-card">
        <b>{t('admin.plugin')}: </b>
        {!data.enabled || !data.plugin ? (
          t('admin.notConfigured')
        ) : (
          <>
            {data.plugin.name}{' '}
            <span className={`badge ${data.plugin.ready ? 'badge--success' : 'badge--error'}`}>
              {data.plugin.ready ? t('admin.ready') : t('admin.notReady')}
            </span>
            {data.plugin.testMode && (
              <>
                {' '}
                <span className="badge badge--warning">{t('automatic.testBadge')}</span>
              </>
            )}
          </>
        )}
      </section>
      <section className="app-card">
        {data.items.length === 0 ? (
          <p className="legal-card__text">{t('admin.empty')}</p>
        ) : (
          <div className="legal-tse-list">
            {data.items.map((item) => (
              <article key={item.id} className="legal-tse">
                <div className="legal-tse__head">
                  <span className="legal-tse__kind">
                    {item.organizationName ?? item.organizationId} · {t(`kinds.${item.kind}`)}
                  </span>
                  <span className="badge badge--neutral">{t(`status.${item.status}`)}</span>
                  {item.overdue && <span className="badge badge--error">{t('admin.overdue')}</span>}
                </div>
                <dl className="legal-facts">
                  <div className="legal-facts__row">
                    <dt>{t('fields.establishment')}</dt>
                    <dd>{item.establishmentAddress}</dd>
                  </div>
                  <div className="legal-facts__row">
                    <dt>{t('history.due')}</dt>
                    <dd>{formatDate(item.dueAt)}</dd>
                  </div>
                  {item.blockedReason && (
                    <div className="legal-facts__row">
                      <dt>{t('history.waitingFor')}</dt>
                      <dd>{t(`blocked.${item.blockedReason}`)}</dd>
                    </div>
                  )}
                  {item.lastError && (
                    <div className="legal-facts__row">
                      <dt>{t('issues.error')}</dt>
                      <dd>
                        {item.lastError.code}: {item.lastError.message}
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
