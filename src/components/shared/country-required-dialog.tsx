'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { useLocale, useTranslations } from 'next-intl';

import { LogOut } from 'lucide-react';

import { useLegalReacceptance } from '@/components/legal/legal-reacceptance-dialog';
import { useDeployment } from '@/components/providers/setup-provider';
import { CountrySelect } from '@/components/shared/country-select';
import { ModalPanel } from '@/components/shared/modal-panel';
import { useRefreshCurrentOrganization } from '@/components/shared/operating-mode-notices';
import { toast } from '@/components/shared/toast';

import { useApiErrorMessage } from '@/hooks/use-api-error-message';
import { usePermissions } from '@/hooks/use-permissions';

import { organizationsApi } from '@/lib/api-client';
import { countryName } from '@/lib/countries';
import { countryRequired } from '@/lib/operating-mode';

import { useAuthStore } from '@/stores/auth-store';

/**
 * Muss ein Admin jetzt das Land festlegen? Organisationen ohne Land (aus der
 * Zeit vor der Länderpflicht): der Dialog fragt einmal danach. Wartet auf
 * neue AGB/AVV; Tour und Neuerungen warten ihrerseits auf ihn.
 * Andere Mitglieder sehen nichts – sie können das Land nicht festlegen.
 */
export function useCountryRequired(): boolean {
  const organization = useAuthStore((s) => s.currentOrganization?.organization);
  const { isAdmin } = usePermissions();
  const { open: legalPending } = useLegalReacceptance();
  return isAdmin && !legalPending && countryRequired(organization);
}

/**
 * Einmalige Frage nach dem Land (Admins, Organisation ohne Land). Blockiert
 * die Oberfläche, bis das Land gesetzt ist (kein Schließen, kein Escape) –
 * wer das nicht jetzt erledigen will, kann sich abmelden. Bis dahin verhält
 * sich die Organisation wie im Ausland; das Land bestimmt, ob Bargeld eine
 * TSE braucht (Deutschland). Ändern kann es danach nur der Support bzw. auf
 * einer eigenen Installation der Betreiber.
 */
export function CountryRequiredDialog() {
  const open = useCountryRequired();
  const t = useTranslations('operatingMode.countryDialog');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const titleId = useId();
  const apiErrorMessage = useApiErrorMessage();
  const refresh = useRefreshCurrentOrganization();
  const logout = useAuthStore((s) => s.logout);
  const organization = useAuthStore((s) => s.currentOrganization?.organization);
  const organizationId = useAuthStore((s) => s.currentOrganization?.organizationId ?? '');
  const selfHosted = useDeployment().mode === 'selfhosted';
  const [country, setCountry] = useState('');
  const [pending, setPending] = useState(false);
  const fieldRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) fieldRef.current?.querySelector<HTMLElement>('select, input, button')?.focus();
  }, [open]);

  if (!open) return null;

  const save = async () => {
    if (!country) return;
    setPending(true);
    try {
      await organizationsApi.setCountry(organizationId, country);
      await refresh();
      toast.success(t('saved', { country: countryName(country, locale) }));
    } catch (error) {
      toast.error(apiErrorMessage(error, tCommon('error')));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="modal__overlay" data-testid="country-required-dialog">
      <ModalPanel titleId={titleId} className="modal__panel--sm">
        <div className="modal__head">
          <h2 id={titleId}>{t('title')}</h2>
        </div>
        <div className="modal__body mode-dialog">
          <p>{t('text', { name: organization?.name ?? '' })}</p>
          <p>{t('why')}</p>
          <div ref={fieldRef}>
            <label className="auth-field">
              <span>{t('label')}</span>
              <CountrySelect value={country} onChange={setCountry} />
            </label>
          </div>
          <p className="mode-dialog__muted">{t(selfHosted ? 'onceSelfHosted' : 'once')}</p>
        </div>
        <div className="modal__foot">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => void logout()}
            disabled={pending}
          >
            <LogOut size={16} aria-hidden />
            <span>{t('logout')}</span>
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void save()}
            disabled={!country || pending}
            data-testid="country-required-submit"
          >
            {pending
              ? tCommon('saving')
              : country
                ? t('submitCountry', { country: countryName(country, locale) })
                : t('submit')}
          </button>
        </div>
      </ModalPanel>
    </div>
  );
}
