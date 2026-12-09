'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';

import { useOrgCurrency } from '@/hooks/use-org-currency';
import { formatMoney } from '@/lib/money/format-money';
import { checkPriceInput, formatPriceInput } from '@/lib/money/price-input';
import type { CurrencyDefinition } from '@/lib/money/types';

interface PriceInputProps {
  /** Betrag, so wie er im Formular steht. */
  value: number | string;
  onChange: (value: number) => void;
  onBlur?: () => void;
  /** Waehrung; Standard die der Organisation (Verwaltung). Geraete reichen useDeviceCurrency() durch. */
  currency?: CurrencyDefinition;
  placeholder?: string;
  invalid?: boolean;
}

/**
 * Betragseingabe: ein Feld mit der Währung als Anhang.
 *
 * Es bleibt ein Textfeld, kein `type="number"`. Dessen Pfeile springen in
 * Ein-Cent-Schritten (CHF: 5 Rappen), das Mausrad verstellt versehentlich den Preis, und
 * je nach Tastatur wird mal Komma und mal Punkt akzeptiert. Hier gelten
 * beide.
 *
 * Formatiert wird erst beim Verlassen des Felds — währenddessen bliebe
 * sonst der Cursor nicht stehen, sobald aus "4," ein "4,00" würde.
 */
export function PriceInput({
  value,
  onChange,
  onBlur,
  currency: currencyProp,
  placeholder,
  invalid,
}: PriceInputProps) {
  const org = useOrgCurrency().currency;
  const currency = currencyProp ?? org;
  const t = useTranslations('apiErrors');
  const [text, setText] = useState(() => formatPriceInput(value, currency));
  const [offStep, setOffStep] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const [editing, setEditing] = useState(false);

  /* Von außen gesetzte Werte übernehmen — etwa beim Öffnen des Dialogs mit
     einem bestehenden Produkt. Während des Tippens nicht, sonst würde die
     Eingabe unter dem Cursor umgeschrieben. */
  useEffect(() => {
    // NaN = unlesbare Eingabe (siehe onChange): den Text stehen lassen, damit sie korrigierbar bleibt.
    if (typeof value === 'number' && Number.isNaN(value)) return;
    if (!editing) setText(formatPriceInput(value, currency));
  }, [value, editing, currency]);

  const read = (input: string) => {
    if (input.trim() === '') return { ok: true, value: 0 } as const;
    return checkPriceInput(input, currency);
  };

  return (
    <>
      <div className="oe-input-group price-group">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className={`input${invalid || offStep || unreadable ? ' input--error' : ''}`}
          placeholder={placeholder ?? formatPriceInput(0, currency)}
          value={text}
          data-step={currency.roundingStep}
          onFocus={() => setEditing(true)}
          onChange={(event) => {
            setText(event.target.value);
            const result = read(event.target.value);
            setOffStep(!result.ok && result.error === 'notOnStep');
            setUnreadable(!result.ok && result.error === 'invalid');
            // Unlesbares meldet NaN, damit das Formular nicht mit 0 speichert.
            onChange(result.ok || result.error === 'notOnStep' ? result.value : Number.NaN);
          }}
          onBlur={() => {
            setEditing(false);
            const result = read(text);
            // Unlesbares bleibt stehen und wird gemeldet, statt einen Preis vorzutäuschen.
            if (result.ok || result.error === 'notOnStep') setText(formatPriceInput(result.value, currency));
            onBlur?.();
          }}
        />
        <span className="oe-input-group__addon">{currency.code}</span>
      </div>
      {unreadable && (
        <span role="alert" className="auth-field__error">
          {t('AMOUNT_INVALID')}
        </span>
      )}
      {offStep && (
        <span role="alert" className="auth-field__error">
          {t('AMOUNT_NOT_ON_STEP', { step: formatMoney(currency.roundingStep, currency) })}
        </span>
      )}
    </>
  );
}
