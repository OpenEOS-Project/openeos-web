'use client';

import { useState } from 'react';
import { notFound } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { BadgePercent, Check, CircleCheck } from 'lucide-react';

import { useDeployment } from '@/components/providers/setup-provider';
import { Button } from '@/components/ui/buttons/button';
import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { useLocaleFormat } from '@/hooks/use-locale-format';
import { usePromoOffer, usePromoOrganizations, useRedeemPromo } from '@/hooks/use-promo';
import { getPathname } from '@/i18n/routing';
import { PROMO_PARAM, promoPath, type PromoOffer, type PromoOrganization } from '@/lib/promo';
import { useAuthStore } from '@/stores/auth-store';

/** Aktionsseite: Angebot, dann Registrieren oder Einlösen. */
export function PromoView({ code }: { code: string }) {
  const t = useTranslations('promo');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const deployment = useDeployment();
  const { isAuthenticated, isLoading: authLoading } = useAuthStore();
  const query = usePromoOffer(code);

  // Eigene Installation: ohne Abrechnung gibt es keine Aktionen.
  if (!deployment.billingEnabled) notFound();

  const href = (path: string) => getPathname({ href: path, locale });

  if (query.isLoading || authLoading) {
    return (
      <p className="text-center text-sm text-tertiary" role="status">
        {t('loading')}
      </p>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-tertiary">{t('loadFailed')}</p>
        <Button color="secondary" onClick={() => void query.refetch()}>
          {tCommon('retry')}
        </Button>
      </div>
    );
  }

  const offer = query.data?.offer;
  if (!offer) {
    return (
      <div className="space-y-6 text-center" data-testid="promo-unavailable">
        <div>
          <h1 className="text-lg font-semibold text-primary">{t('unavailable.title')}</h1>
          <p className="mt-2 text-sm text-tertiary">
            {isAuthenticated ? t('unavailable.textSignedIn') : t('unavailable.text')}
          </p>
        </div>
        <Button className="w-full" href={href(isAuthenticated ? '/dashboard' : '/register')}>
          {isAuthenticated ? t('toDashboard') : t('register')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="promo-offer">
      <OfferDetails offer={offer} />
      {isAuthenticated ? (
        <RedeemForm code={code} offer={offer} dashboardHref={href('/dashboard')} />
      ) : (
        <div className="space-y-3">
          <Button className="w-full" href={href(`/register?${PROMO_PARAM}=${encodeURIComponent(code)}`)}>
            {t('register')}
          </Button>
          <Button
            className="w-full"
            color="secondary"
            href={href(`/login?redirect=${encodeURIComponent(href(promoPath(code)))}`)}
          >
            {t('login')}
          </Button>
          <p className="text-center text-xs text-tertiary">{t('loginHint')}</p>
        </div>
      )}
    </div>
  );
}

function OfferDetails({ offer }: { offer: PromoOffer }) {
  const t = useTranslations('promo');
  const { formatCurrency, formatDate } = useLocaleFormat();
  const { percent, durationMonths: months } = offer;

  const conditions = [
    t('conditions.period', { months }),
    ...(offer.newCustomersOnly ? [t('conditions.newCustomers')] : []),
    t('conditions.once'),
    t('conditions.notCombined'),
    ...(offer.redeemableUntil ? [t('conditions.until', { date: formatDate(offer.redeemableUntil) })] : []),
  ];

  return (
    <>
      <div className="text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-brand-secondary">
          <BadgePercent className="size-6 text-brand-primary" aria-hidden />
        </div>
        <p className="text-sm text-tertiary">{t('partner', { partner: offer.partnerName })}</p>
        <h1 className="mt-1 text-xl font-semibold text-primary">{t('title', { percent, months })}</h1>
        <p className="mt-2 text-sm text-tertiary">{t('text', { percent, months })}</p>
      </div>

      <dl className="space-y-2 rounded-lg border border-secondary bg-secondary p-4 text-sm">
        <PriceRow
          label={t('pricePerDay')}
          price={formatCurrency(offer.discountedPricePerDay)}
          before={t('insteadOf', { price: formatCurrency(offer.pricePerDay) })}
        />
        {offer.monthlyCap !== null && offer.discountedMonthlyCap !== null && (
          <PriceRow
            label={t('monthlyCap')}
            price={formatCurrency(offer.discountedMonthlyCap)}
            before={t('insteadOf', { price: formatCurrency(offer.monthlyCap) })}
          />
        )}
      </dl>

      <ul className="space-y-2 text-sm text-tertiary">
        {conditions.map((text) => (
          <li key={text} className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-brand-primary" aria-hidden />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function PriceRow({ label, price, before }: { label: string; price: string; before: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-tertiary">{label}</dt>
      <dd className="shrink-0 whitespace-nowrap text-right">
        <strong className="text-primary">{price}</strong> <span className="text-xs text-tertiary">{before}</span>
      </dd>
    </div>
  );
}

function RedeemForm({
  code,
  offer,
  dashboardHref,
}: {
  code: string;
  offer: PromoOffer;
  dashboardHref: string;
}) {
  const t = useTranslations('promo');
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate } = useLocaleFormat();
  const organizations = usePromoOrganizations(code, true);
  const redeem = useRedeemPromo(code);
  const [chosen, setChosen] = useState<string | null>(null);

  if (organizations.isLoading) {
    return <p className="text-center text-sm text-tertiary">{t('loading')}</p>;
  }
  if (organizations.isError) {
    return <p className="text-center text-sm text-tertiary">{t('loadFailed')}</p>;
  }

  const list = organizations.data ?? [];
  const eligible = list.filter((o) => o.status === 'eligible');
  const selected = eligible.find((o) => o.id === chosen) ?? (eligible.length === 1 ? eligible[0] : null);

  if (redeem.data && selected) {
    return (
      <div className="space-y-4 text-center" role="status" data-testid="promo-redeemed">
        <CircleCheck className="mx-auto size-8 text-success-primary" aria-hidden />
        <p className="text-sm text-primary">
          {t('redeemed', {
            organization: selected.name,
            percent: redeem.data.percent,
            date: formatDate(redeem.data.validUntil),
          })}
        </p>
        <Button className="w-full" href={dashboardHref}>
          {t('toDashboard')}
        </Button>
      </div>
    );
  }

  if (list.length === 0) {
    return (
      <div className="space-y-4 text-center">
        <p className="text-sm text-tertiary">{t('noOrganization')}</p>
        <Button className="w-full" color="secondary" href={dashboardHref}>
          {t('toDashboard')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2" disabled={redeem.isPending}>
        <legend className="mb-2 text-sm font-medium text-primary">{t('chooseOrganization')}</legend>
        {list.map((organization: PromoOrganization) => {
          const open = organization.status === 'eligible';
          return (
            <label
              key={organization.id}
              className="flex items-start gap-3 rounded-lg border border-secondary p-3 text-sm"
            >
              <input
                type="radio"
                name="promo-organization"
                className="mt-1"
                value={organization.id}
                checked={selected?.id === organization.id}
                disabled={!open}
                onChange={() => {
                  redeem.reset();
                  setChosen(organization.id);
                }}
              />
              <span className="min-w-0">
                <span className="block break-words font-medium text-primary">{organization.name}</span>
                {!open && <span className="block text-xs text-tertiary">{t(`status.${organization.status}`)}</span>}
              </span>
            </label>
          );
        })}
      </fieldset>

      {redeem.isError && (
        <p role="alert" className="text-sm text-error-primary">
          {apiErrorMessage(redeem.error, t('redeemFailed'))}
        </p>
      )}

      {eligible.length > 0 ? (
        <Button
          className="w-full"
          onClick={() => selected && redeem.mutate(selected.id)}
          isDisabled={!selected}
          isLoading={redeem.isPending}
        >
          {t('redeem', { percent: offer.percent })}
        </Button>
      ) : (
        <Button className="w-full" color="secondary" href={dashboardHref}>
          {t('toDashboard')}
        </Button>
      )}
    </div>
  );
}
