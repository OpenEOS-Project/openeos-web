'use client';

import { usePosDemo } from '../hooks/use-pos-demo';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Banner,
  Button,
  Chip,
  Chips,
  ChoiceGroup,
  Icon,
  Keypad,
  Prompt,
  Spinner,
  Stepper,
  type ChoiceOption,
} from '@openeos/ui';
import { useDeviceOperatingMode } from '@/hooks/use-operating-mode';
import { useDeviceServerQuote } from '@/hooks/use-server-quote';
import { useDeviceCurrency } from '@/hooks/use-device-currency';
import { useFormatPrice } from '@/hooks/use-format-price';
import { deviceApi } from '@/lib/api-client';
import { useDeviceStore } from '@/stores/device-store';
import type { AppliedVoucher } from '@/stores/cart-store';
import type { DiscountVoucher } from '@/types/discount-voucher';
import type { PaymentMethod } from '@/types/payment';
import { tokenTenders, tokenValue, tokensValueCents, type TokenTender, type TokenType } from '@/types/token';
import { shouldOpenCashDrawer } from '@/utils/cash-drawer';
import { initialPayMethod, isTestPayMethod, type PayMethod, type PosCardMode } from '@/utils/pos-card-mode';
import { toCents } from '@/lib/money/rounding';
import { errorReason } from '../hooks/use-pos-checkout';
import { usePosCompact } from '../hooks/use-pos-compact';
import {
  isCashReceivedValid,
  isManualDiscountValid,
  methodDue,
  parseCustomTip,
  payErrorAction,
  prepareCharge,
} from '../utils/checkout-money';
import { useSumupCheckout } from '../hooks/use-sumup-checkout';
import { PosSheet } from './pos-sheet';

/** `tokens`: Wertmarken eingeben (vollständig mit Marken: Abschluss ohne Geld). */
type Method = PayMethod | 'tokens';

export interface PayResult {
  /**
   * `sumup` = Lesegerät, `card` = externes Terminal (nur Buchung), `free` =
   * Betrag 0, `tokens` = nur mit Wertmarken bezahlt, `test_cash`/`test_card`
   * = simulierte Testzahlung (Testbestellungen, kein Geld).
   */
  method: 'cash' | 'card' | 'sumup' | 'free' | 'tokens' | 'test_cash' | 'test_card';
  amountReceived?: number;
  tip: number;
  transactionId?: string | null;
  /** Vom Gast erhaltene Wertmarken (der Rest geht über `method`). */
  tokens?: TokenTender[];
  /** Marken mehr wert als offen: Rest als Trinkgeld gebucht. */
  tokenExcessAsTip?: boolean;
  /** Wert der Marken (Euro), für das Abschluss-Blatt. */
  tokenValue?: number;
  /**
   * Kennung der Belastung (UUID): das Blatt legt sie je Kassierung an. Sie steht
   * am Ergebnis, das als „nicht gespeichert“ im sessionStorage liegt — „Erneut
   * speichern“ wiederholt damit dieselbe Belastung (die API bucht sie nicht
   * doppelt); ein neuer Verkauf bekommt eine neue.
   */
  requestId?: string;
  /** Was die Zahlart kassiert (Geld nach Marken, inkl. Trinkgeld) — der angezeigte Betrag. */
  expectedTotal?: number;
  /**
   * Beim Start der Belastung festgehalten (`stampCharge`): die offenen
   * Bestellungen und der Zahlbetrag. Eine Wiederholung bucht genau diese,
   * auch wenn sie lokal inzwischen bezahlt aussehen (gebucht, Antwort verloren).
   */
  orderIds?: string[];
  payableDue?: number;
}

export interface PayDiscount {
  vouchers: DiscountVoucher[];
  applied: AppliedVoucher[];
  onApply: (voucher: Omit<AppliedVoucher, 'uid'>) => void;
  onRemove: (uid: string) => void;
}

interface PaySheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Zu zahlen (nach Rabatt). */
  amount: number;
  /** Enthaltenes Pfand (Unterzeile „inkl. … Pfand“). */
  pfandIncluded?: number;
  /**
   * `sumup` mit Lesegerät, `sumup_test` = Lesegerät, aber Testmodus
   * (Zahlart deaktiviert), `manual` als Buchung ohne Gerät, `null` = keine Karte.
   */
  card: PosCardMode;
  /** Rabatt-Bons (nur beim Kassieren des Warenkorbs). */
  discount?: PayDiscount | null;
  /** „Rechnung teilen“ — nur wenn es etwas zu teilen gibt. */
  onSplit?: () => void;
  /** Bucht die Zahlung; wirft bei Fehlern (die Kasse zeigt sie als Hinweis). */
  onPay: (result: PayResult) => Promise<void>;
  /** Offline: Abschließen gesperrt. */
  disabled?: boolean;
  /**
   * Markentypen (Wertmarken), die die Kasse annimmt — leer/fehlend ohne
   * Wertmarken (nur „Alle Funktionen“, in DE mit Cloud-TSE).
   */
  tokenTypes?: TokenType[];
  /**
   * Testbestellungen (Testmodus): statt echter Zahlarten „Bar (Test)“ und
   * „Karte (Test)“ — simuliert, ohne Kassenlade, Kassenbuch und TSE. Gilt
   * in jeder Betriebsart außer „Nur Bons“ (dort gibt es kein Blatt).
   */
  testMode?: boolean;
  /**
   * Schlüssel in `sessionStorage`, unter dem eine erfolgreiche, aber nicht
   * gespeicherte Kartenzahlung liegt — nach Neuladen bleibt „Erneut
   * speichern“ erreichbar statt erneut zu kassieren.
   */
  persistKey?: string;
  /**
   * Der Betrag stammt von der API (Abfrage der offenen Bestellungen) und
   * konnte nicht geholt werden: Hinweis mit „Erneut abfragen“, kassieren
   * gesperrt (über `disabled`). Text der Meldung (Grund der API, z. B.
   * AMOUNT_NOT_ON_STEP, ORDER_ALREADY_PAID).
   */
  quoteError?: string | null;
  onRetryQuote?: () => void;
  /** Offene Bestellungen, die diese Belastung kassiert (werden am Ergebnis gespeichert). */
  chargeOrderIds?: string[];
  /** Trinkgeld anbieten (Karte). Aus bei Teilzahlungen: die API bucht kein Trinkgeld. */
  allowTip?: boolean;
  /**
   * Genaue Beträge je Bestellung (Summe = `amount`) in der Reihenfolge der
   * Zahlung. Bargeld rundet je Bestellung auf den Schritt der Währung (CHF
   * 0.05, wie die API); Karte und alles andere kassieren genau. Fehlt: eine
   * Bestellung über `amount`.
   */
  cashParts?: number[];
  /**
   * Barbetrag je Teil selbst bestimmen (Teilzahlung nach Positionen: die
   * Teile sind schon die gerundeten Barbeträge). Fehlt: `methodDue`.
   */
  cashDueOverride?: number;
  /**
   * Gewählte Zahlart für die Preisanfrage (`payment-quote`): Bar und „Bar
   * (Test)“ liefern ihre Zahlart (gerundeter Betrag), alles andere `null`
   * (genauer Betrag).
   */
  onMethodChange?: (method: PaymentMethod | null) => void;
}

const TIP_PRESETS = [0.5, 1, 2] as const;

/**
 * Schnellwahl wie im Entwurf: Passend, nächste 10 €, nächste 20 €, 50 € —
 * nur Werte ≥ Betrag, ohne Doppelte, höchstens drei Knöpfe. Geliefert
 * werden die Beträge nach „Passend“.
 */
export function quickAmounts(amount: number): number[] {
  const cents = Math.round(amount * 100);
  const candidates = [cents, Math.ceil(cents / 1000) * 1000, Math.ceil(cents / 2000) * 2000, 5000];
  return candidates
    .filter((v, i, all) => all.indexOf(v) === i && v >= cents)
    .slice(0, 3)
    .slice(1)
    .map((v) => v / 100);
}

/** Kartenzahlung erfolgreich, Bestellung nicht gespeichert — übersteht Neuladen. */
function readUnsaved(key: string | undefined): PayResult | null {
  if (!key || typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as PayResult) : null;
  } catch {
    return null;
  }
}

function writeUnsaved(key: string | undefined, value: PayResult | null) {
  if (!key || typeof window === 'undefined') return;
  try {
    if (value) window.sessionStorage.setItem(key, JSON.stringify(value));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Speicher voll/gesperrt: dann nur im Blatt
  }
}

/**
 * Kassieren-Blatt: links der Betrag und die Zahlart, rechts die Eingabe
 * (Bar: gegeben/Rückgeld; Karte: Trinkgeld und Lesegerät; Rabatt: Bons).
 *
 * Ohne Bargeld („Bargeldlos“ oder „Alle Funktionen“ ohne TSE in
 * Deutschland) gibt es keine Bar-Zahlart, keine Schnellwahl und kein Rückgeld; Karte (mit Trinkgeld), Rabatt und
 * „Rechnung teilen“ bleiben. Gilt für jede Stelle, die dieses Blatt nutzt
 * (Warenkorb, offene Bestellungen, Verlauf, Teilen).
 *
 * Testbestellungen (`testMode`): „Bar (Test)“ (mit Rückgeldrechner, ohne
 * Kassenlade) und „Karte (Test)“ statt Bar/Karte — auch ohne Bargeld,
 * TSE oder SumUp. So lässt sich der Kassenablauf im Testmodus immer
 * durchspielen; echtes Geld wird dabei nie gebucht.
 */
export function PaySheet({
  open,
  onClose,
  title,
  subtitle,
  amount,
  pfandIncluded = 0,
  card,
  discount,
  onSplit,
  onPay,
  disabled = false,
  persistKey,
  tokenTypes = [],
  testMode = false,
  quoteError = null,
  onRetryQuote,
  chargeOrderIds,
  allowTip = true,
  cashParts,
  cashDueOverride,
  onMethodChange,
}: PaySheetProps) {
  const t = useTranslations('pos.pay');
  const tApiErrors = useTranslations('apiErrors');
  const formatPrice = useFormatPrice();
  const currency = useDeviceCurrency();
  // API mit expectedTotal/requestId (nur außerhalb des Euro): nur dann stempelt das Blatt die Belastung.
  const serverQuote = useDeviceServerQuote();
  // Demo-Veranstaltung: wird nie aktiviert — eigener Hinweis ohne „gelöscht“.
  const demo = usePosDemo();
  const compact = usePosCompact();
  const cashless = !useDeviceOperatingMode().cashAllowed;
  const deviceSettings = useDeviceStore((s) => s.settings);
  const firstMethod = initialPayMethod({
    cashless,
    card,
    hasVouchers: !!discount && discount.vouchers.length > 0,
    testMode,
  });

  const [method, setMethod] = useState<Method | null>(firstMethod);
  const [given, setGiven] = useState('');
  /** Nach einer Schnellwahl beginnt die nächste Ziffer einen neuen Betrag. */
  const [quickPicked, setQuickPicked] = useState(false);
  const [tip, setTip] = useState(0);
  const [customTip, setCustomTip] = useState<string | null>(null);
  const [manual, setManual] = useState<DiscountVoucher | null>(null);
  const [manualValue, setManualValue] = useState('');
  const [busy, setBusy] = useState(false);
  /** Kartenzahlung gelungen, Buchung gescheitert — nur „Erneut speichern“. */
  const [unsaved, setUnsaved] = useState<PayResult | null>(null);
  const drawerOpened = useRef(false);
  /** Wertmarken je Typ (Stück) und ob ein Überschuss Trinkgeld wird. */
  const [tokenCounts, setTokenCounts] = useState<Record<string, number>>({});
  const [excessAsTip, setExcessAsTip] = useState(false);
  const tokenCents = tokensValueCents(tokenTypes, tokenCounts);
  const amountCents = Math.round(amount * 100);
  /** Bar oder „Bar (Test)“: Eingabe „Gegeben“ mit Rückgeld; nur hier wird gerundet. */
  const cashInput = method === 'cash' || method === 'test_cash';
  /** Geld, das nach den Marken noch offen ist (genau: Karte, Rest). */
  const exactMoneyDue = Math.max(0, amountCents - tokenCents) / 100;
  /** Barbetrag: je Bestellung auf den Rundungsschritt (CHF 0.05), sonst genau. */
  const cashMoneyDue =
    cashDueOverride ?? methodDue(cashParts ?? [amount], tokenCents, 'cash', currency);
  /** Was die gewählte Zahlart kassiert: Bar gerundet, alles andere genau. */
  const moneyDue = cashInput ? cashMoneyDue : exactMoneyDue;
  const cashRounding = Math.round((cashMoneyDue - exactMoneyDue) * 100) / 100;
  const quoteMethod: PaymentMethod | null = cashInput ? (method as 'cash' | 'test_cash') : null;
  useEffect(() => {
    if (open) onMethodChange?.(quoteMethod);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei Wechsel melden
  }, [open, quoteMethod]);
  /** Marken mehr wert als offen (Wechselgeld in Marken gibt es nicht). */
  const tokenExcess = Math.max(0, tokenCents - amountCents) / 100;
  const tokenFields = (): Pick<PayResult, 'tokens' | 'tokenExcessAsTip' | 'tokenValue'> =>
    tokenCents > 0
      ? {
          tokens: tokenTenders(tokenCounts),
          tokenValue: tokenCents / 100,
          ...(tokenExcess > 0 ? { tokenExcessAsTip: true } : {}),
        }
      : {};

  /** Kennung des laufenden Versuchs: bleibt nach einem Fehler für den nächsten Versuch derselben Belastung. */
  const pendingRequestId = useRef<string | null>(null);
  const sumupStarted = useRef<{
    total: number;
    tip: number;
    due: number;
    orderIds?: string[];
    tokens: Pick<PayResult, 'tokens' | 'tokenExcessAsTip' | 'tokenValue'>;
  } | null>(null);

  const run = async (base: PayResult) => {
    const withTokens = base.tokens ? base : { ...base, ...tokenFields() };
    // Wiederholung („Erneut speichern“): requestId und expectedTotal des
    // ersten Versuchs bleiben. Sonst: Betrag der Anzeige, neue Kennung.
    // Bestellungen und Betrag der Belastung werden mitgespeichert (`stampCharge`).
    // Nur mit `payment-quote`; sonst bleibt das Ergebnis wie bisher.
    const result = prepareCharge(withTokens, {
      serverQuote,
      // Bar kassiert den gerundeten Betrag (Marken genau), alles andere genau.
      due: cashInput ? Math.round(amountCents + cashRounding * 100) / 100 : amount,
      orderIds: chargeOrderIds,
      pendingRequestId: pendingRequestId.current,
    });
    pendingRequestId.current = result.requestId ?? null;
    setBusy(true);
    try {
      await onPay(result);
      pendingRequestId.current = null;
      setUnsaved(null);
      writeUnsaved(persistKey, null);
    } catch (error) {
      if (payErrorAction(errorReason(error)) === 'abandon-retry') {
        // Die Belastung ist schon gebucht (für andere Bestellungen): nicht
        // noch einmal anbieten, weder „Erneut speichern“ noch neu kassieren.
        pendingRequestId.current = null;
        setUnsaved(null);
        writeUnsaved(persistKey, null);
        onClose();
      } else if (result.method === 'sumup') {
        setUnsaved(result);
        writeUnsaved(persistKey, result);
      }
    } finally {
      setBusy(false);
    }
  };

  const sumup = useSumupCheckout(({ transactionId }) => {
    // Was beim Start am Lesegerät belastet wurde, nicht der Stand bei Erfolg:
    // während des Wartens kann sich Betrag oder Bestellungen ändern (Gastbestellung).
    // Ohne `payment-quote` wie bisher: Trinkgeld des Blatts bei Erfolg.
    const started = serverQuote ? sumupStarted.current : null;
    void run(
      started
        ? {
            method: 'sumup',
            tip: started.tip,
            transactionId,
            expectedTotal: started.total,
            payableDue: started.due,
            ...(started.orderIds ? { orderIds: started.orderIds } : {}),
            ...started.tokens,
          }
        : { method: 'sumup', tip, transactionId },
    );
  });
  /** Belastung am Lesegerät beginnt: Betrag, Trinkgeld, Marken und Bestellungen festhalten. */
  const startSumup = () => {
    sumupStarted.current = {
      total: cardTotal,
      tip,
      due: amount,
      orderIds: chargeOrderIds,
      tokens: tokenFields(),
    };
    sumup.start(cardTotal);
  };
  const setTokenCount = (id: string, count: number) => {
    setTokenCounts((prev) => ({ ...prev, [id]: Math.max(0, Math.min(999, count)) }));
    setExcessAsTip(false);
  };

  // Beim Öffnen zurücksetzen.
  useEffect(() => {
    if (!open) return;
    setMethod(firstMethod);
    setGiven('');
    setQuickPicked(false);
    setTip(0);
    setCustomTip(null);
    setManual(null);
    setManualValue('');
    setUnsaved(readUnsaved(persistKey));
    pendingRequestId.current = null;
    setTokenCounts({});
    setExcessAsTip(false);
    drawerOpened.current = false;
    sumup.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Kassenlade beim ersten Wechsel auf Bar je Vorgang öffnen (wie bisher
  // beim Öffnen des Bar-Dialogs) — Rückgeld lässt sich so schon während
  // der Eingabe abzählen. Nur, wenn dem Gerät ein Drucker mit Lade
  // zugeordnet ist: sonst lehnt die API jeden Aufruf ab (#85).
  useEffect(() => {
    if (
      !shouldOpenCashDrawer({
        open,
        method,
        amount,
        cashless,
        settings: deviceSettings,
        alreadyOpened: drawerOpened.current,
      })
    ) {
      return;
    }
    drawerOpened.current = true;
    deviceApi.openCashDrawer('payment').catch(() => {});
  }, [open, cashless, method, amount, deviceSettings]);

  const givenAmount = given ? parseInt(given, 10) / 100 : 0;
  // Bar und Karte kassieren nur, was nach den Wertmarken offen ist.
  const change = givenAmount - moneyDue;
  const quick = useMemo(() => quickAmounts(moneyDue), [moneyDue]);
  const roundUpTip = Math.max(0, Math.round((Math.ceil(moneyDue - 0.0001) - moneyDue) * 100) / 100);
  /** Karte: Betrag + Trinkgeld — dieselbe Zahl in Anzeige, Lesegerät und expectedTotal. */
  const cardTotal = (toCents(moneyDue) + toCents(tip)) / 100;
  /** Barbetrag nicht auf dem Rundungsschritt (CHF 0.05, nur Bar): Abschluss gesperrt, Hinweis. */
  const givenOffStep = cashInput && !!given && !isCashReceivedValid(givenAmount, currency);
  const cardBusy = sumup.busy || sumup.state === 'success';
  const locked = busy || cardBusy || !!unsaved;

  // Modus wechselt bei offenem Blatt (Socket): Bar nicht stehen lassen;
  // Testmodus endet/beginnt: echte bzw. Testzahlart nicht stehen lassen.
  useEffect(() => {
    if (!open) return;
    const stale =
      (cashless && method === 'cash') ||
      (testMode && (method === 'cash' || method === 'card')) ||
      (!testMode && isTestPayMethod(method));
    if (stale) setMethod(firstMethod);
  }, [open, cashless, method, firstMethod, testMode]);

  const testOptions: ChoiceOption<Method>[] = [
    { id: 'test_cash', label: t('testCash'), icon: 'cash', hint: t('testHint') },
    { id: 'test_card', label: t('testCard'), icon: 'contactless', hint: t('testHint') },
  ];

  const methodOptions: ChoiceOption<Method>[] = [
    ...(testMode ? testOptions : []),
    ...(cashless || testMode ? [] : [{ id: 'cash' as const, label: t('cash'), icon: 'cash' as const }]),
    ...(card && !testMode
      ? [
          {
            id: 'card' as const,
            label: t('card'),
            icon: 'contactless' as const,
            // Testmodus: keine echte Kartenzahlung, kein Aufruf am Lesegerät.
            disabled: card === 'sumup_test',
            hint:
              card === 'manual'
                ? t('cardManualHint')
                : card === 'sumup_test'
                  ? t('cardTestModeHint')
                  : undefined,
          },
        ]
      : []),
    ...(tokenTypes.length > 0
      ? [
          {
            id: 'tokens' as const,
            label: tokenCents > 0 ? t('tokensWithValue', { amount: formatPrice(tokenCents / 100) }) : t('tokens'),
            icon: 'ticket' as const,
          },
        ]
      : []),
    ...(discount && discount.vouchers.length > 0
      ? [{ id: 'discount' as const, label: t('discount'), icon: 'percent' as const }]
      : []),
  ];

  const pressCash = (key: string) => {
    const base = quickPicked ? '' : given;
    setQuickPicked(false);
    if (key === 'backspace') setGiven(base.slice(0, -1));
    else setGiven((base + key).replace(/^0+/, '').slice(0, 6));
  };
  const pickQuick = (value: number) => {
    setGiven(String(Math.round(value * 100)));
    setQuickPicked(true);
  };
  const pressManual = (key: string) => {
    if (key === 'backspace') setManualValue((g) => g.slice(0, -1));
    else setManualValue((g) => (g + key).replace(/^0+/, '').slice(0, 6));
  };

  const applyVoucher = (voucher: DiscountVoucher) => {
    if (!discount) return;
    if (voucher.type === 'manual') {
      setManual(voucher);
      setManualValue('');
      return;
    }
    discount.onApply({
      id: voucher.id,
      name: voucher.name,
      amount: Number(voucher.amount ?? 0),
      allowMultiple: voucher.allowMultiplePerOrder,
    });
  };

  /** Eingegebener Rabatt (Tastatur) liegt nicht auf dem Rundungsschritt (CHF 0.05). */
  const manualOffStep = !!manualValue && !isManualDiscountValid(parseInt(manualValue, 10) / 100, currency);

  const confirmManual = () => {
    if (!discount || !manual || !manualValue || manualOffStep) return;
    discount.onApply({
      id: manual.id,
      name: manual.name,
      amount: parseInt(manualValue, 10) / 100,
      allowMultiple: manual.allowMultiplePerOrder,
    });
    setManual(null);
    setManualValue('');
  };

  // ── Fuß ────────────────────────────────────────────────────────────
  let primary: React.ReactNode;
  if (unsaved) {
    primary = (
      <Button variant="primary" size="lg" className="oe-grow" loading={busy} onClick={() => run(unsaved)}>
        {!busy && <Icon name="refresh" />}
        {t('saveAgain')}
      </Button>
    );
  } else if (amount <= 0) {
    primary = (
      <Button
        variant="primary"
        size="lg"
        className="oe-grow"
        loading={busy}
        disabled={disabled}
        onClick={() => run({ method: 'free', tip: 0 })}
      >
        {!busy && <Icon name="check" />}
        {t('completeFree')}
      </Button>
    );
  } else if (tokenCents > 0 && exactMoneyDue <= 0) {
    // Vollständig mit Wertmarken bezahlt (ggf. Überschuss als Trinkgeld).
    primary = (
      <Button
        variant="primary"
        size="lg"
        className="oe-grow"
        loading={busy}
        disabled={disabled || (tokenExcess > 0 && !excessAsTip)}
        onClick={() => run({ method: 'tokens', tip: 0, ...tokenFields() })}
      >
        {!busy && <Icon name="check" />}
        {t('tokensComplete')}
      </Button>
    );
  } else if (method === 'tokens') {
    // Marken decken nicht alles: weiter zur Zahlart für den Rest.
    const restMethod: Method | null = testMode
      ? 'test_cash'
      : !cashless
        ? 'cash'
        : card && card !== 'sumup_test'
          ? 'card'
          : null;
    primary = (
      <Button
        variant="primary"
        size="lg"
        className="oe-grow"
        disabled={!restMethod}
        onClick={() => restMethod && setMethod(restMethod)}
      >
        <Icon name="arrow-right" />
        {tokenCents > 0 ? t('tokensRest', { amount: formatPrice(moneyDue) }) : t('continue')}
      </Button>
    );
  } else if (method === 'cash' || method === 'test_cash') {
    primary = (
      <Button
        variant="primary"
        size="lg"
        className="oe-grow"
        loading={busy}
        disabled={disabled || !given || change < -0.0001 || givenOffStep}
        onClick={() => run({ method, amountReceived: givenAmount, tip: 0 })}
      >
        {!busy && <Icon name="check" />}
        {method === 'test_cash' ? t('testComplete') : t('complete')}
      </Button>
    );
  } else if (method === 'test_card') {
    primary = (
      <Button
        variant="primary"
        size="lg"
        className="oe-grow"
        loading={busy}
        disabled={disabled}
        onClick={() => run({ method: 'test_card', tip: 0 })}
      >
        {!busy && <Icon name="check" />}
        {t('testCardBook', { amount: formatPrice(moneyDue) })}
      </Button>
    );
  } else if (method === 'card' && card === 'manual') {
    primary = (
      <Button
        variant="primary"
        size="lg"
        className="oe-grow"
        loading={busy}
        disabled={disabled}
        onClick={() => run({ method: 'card', tip: 0 })}
      >
        {!busy && <Icon name="check" />}
        {t('cardManual', { amount: formatPrice(moneyDue) })}
      </Button>
    );
  } else if (method === 'card' && card === 'sumup') {
    primary = sumup.busy ? (
      <Button variant="secondary" size="lg" className="oe-grow" onClick={() => sumup.cancel()}>
        <Icon name="x" />
        {t('cardCancel')}
      </Button>
    ) : (
      <Button
        variant="primary"
        size="lg"
        className="oe-grow"
        loading={busy || sumup.state === 'success'}
        disabled={disabled}
        onClick={startSumup}
      >
        {!(busy || sumup.state === 'success') && <Icon name="contactless" />}
        {sumup.state === 'failed' || sumup.state === 'cancelled'
          ? t('cardRetry')
          : t('cardStart', { amount: formatPrice(cardTotal) })}
      </Button>
    );
  } else if (method === 'discount' && firstMethod && firstMethod !== 'discount') {
    primary = (
      <Button variant="primary" size="lg" className="oe-grow" onClick={() => setMethod(firstMethod)}>
        <Icon name="arrow-right" />
        {t('continue')}
      </Button>
    );
  } else {
    // Bargeldlos ohne nutzbare Karte: nichts zu kassieren.
    primary = (
      <Button variant="primary" size="lg" className="oe-grow" disabled>
        <Icon name="ban" />
        {t('noMethod')}
      </Button>
    );
  }

  // ── Rechte Spalte ──────────────────────────────────────────────────
  let right: React.ReactNode = null;
  if (unsaved) {
    right = (
      <Banner tone="danger" icon={<Icon name="alert" />} title={t('unsavedTitle')}>
        {t('unsavedText', {
          amount: formatPrice(
            unsaved.expectedTotal ?? Math.max(0, amount - (unsaved.tokenValue ?? 0)) + unsaved.tip,
          ),
          id: unsaved.transactionId ?? '-',
        })}
      </Banner>
    );
  } else if (amount <= 0) {
    right = (
      <Prompt icon="check-circle" title={t('freeTitle')} text={t('freeText')} />
    );
  } else if (method === 'tokens') {
    right = (
      <>
        <ul className="pos-list" aria-label={t('tokensList')}>
          {tokenTypes.map((type) => {
            const count = tokenCounts[type.id] || 0;
            return (
              <li key={type.id} className="pos-list__row">
                <span className="pos-list__main">
                  <b>
                    {type.color && (
                      <span
                        aria-hidden
                        style={{
                          display: 'inline-block',
                          width: 12,
                          height: 12,
                          borderRadius: 999,
                          background: type.color,
                          marginRight: 8,
                          verticalAlign: 'middle',
                        }}
                      />
                    )}
                    {type.name}
                  </b>
                  <small>
                    {formatPrice(tokenValue(type))}
                    {type.kind === 'single_purpose' ? ` · ${t('tokensSinglePurpose', { rate: Number(type.vatRate) })}` : ''}
                  </small>
                </span>
                <Stepper
                  value={count}
                  onDecrement={() => setTokenCount(type.id, count - 1)}
                  onIncrement={() => setTokenCount(type.id, count + 1)}
                  labels={{
                    decrease: t('tokensDecrease', { name: type.name }),
                    increase: t('tokensIncrease', { name: type.name }),
                  }}
                />
              </li>
            );
          })}
        </ul>
        {tokenExcess > 0 ? (
          <Banner tone="warn" icon={<Icon name="alert" />} title={t('tokensExcessTitle', { amount: formatPrice(tokenExcess) })}>
            <p>{t('tokensExcessText')}</p>
            <label className="pos-check">
              <input type="checkbox" checked={excessAsTip} onChange={(e) => setExcessAsTip(e.target.checked)} />{' '}
              {t('tokensExcessAsTip', { amount: formatPrice(tokenExcess) })}
            </label>
          </Banner>
        ) : (
          <p className="pos-hint">
            {tokenCents > 0
              ? moneyDue > 0
                ? t('tokensRestHint', { tokens: formatPrice(tokenCents / 100), rest: formatPrice(moneyDue) })
                : t('tokensCoveredHint')
              : t('tokensHint')}
          </p>
        )}
      </>
    );
  } else if (cashInput) {
    right = (
      <>
        {method === 'test_cash' && (
          <Banner tone="info" icon={<Icon name="info" />} title={t('testTitle')}>
            {demo ? t('testDemoText') : t('testCashText')}
          </Banner>
        )}
        <div className="oe-given">
          <span className="oe-label">{t('given')}</span>
          <b>{given ? formatPrice(givenAmount) : ''}</b>
          <span className={given && change < -0.0001 ? 'oe-change oe-change--neg' : 'oe-change'}>
            {!given
              ? t('givenHint')
              : change >= -0.0001
                ? t('change', { amount: formatPrice(Math.max(0, change)) })
                : t('missing', { amount: formatPrice(-change) })}
          </span>
        </div>
        <div className="pos-quick">
          <Button variant="secondary" onClick={() => pickQuick(moneyDue)}>
            {t('exact')}
          </Button>
          {quick.map((value) => (
            <Button key={value} variant="secondary" onClick={() => pickQuick(value)}>
              {formatPrice(value)}
            </Button>
          ))}
        </div>
        {givenOffStep && (
          <p className="pos-hint" role="alert">
            {tApiErrors('AMOUNT_NOT_ON_STEP', { step: formatPrice(currency.roundingStep) })}
          </p>
        )}
        <Keypad
          keys={['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'backspace']}
          onKey={pressCash}
          labels={{ backspace: t('backspace') }}
          aria-label={t('keypad')}
        />
      </>
    );
  } else if (method === 'test_card') {
    right = (
      <Prompt
        icon="card"
        title={t('testCardTitle')}
        text={
          demo
            ? t('testCardDemoText', { amount: formatPrice(moneyDue) })
            : t('testCardText', { amount: formatPrice(moneyDue) })
        }
      />
    );
  } else if (method === 'card' && card === 'manual') {
    right = <Prompt icon="card" title={t('cardManualTitle')} text={t('cardManualText', { amount: formatPrice(moneyDue) })} />;
  } else if (method === 'card' && card === 'sumup') {
    if (sumup.busy || sumup.state === 'success') {
      right = (
        <Prompt
          icon={sumup.state === 'success' ? 'check-circle' : 'contactless'}
          title={sumup.state === 'success' ? t('cardSuccess') : t('cardWaitTitle')}
          text={
            sumup.state === 'initiating'
              ? t('cardProcessing')
              : t('cardWaitText', { amount: formatPrice(cardTotal) })
          }
        >
          <Spinner />
        </Prompt>
      );
    } else {
      right = (
        <>
          {(sumup.state === 'failed' || sumup.state === 'cancelled') && (
            <Banner tone="danger" icon={<Icon name="alert" />}>
              {sumup.state === 'failed' ? sumup.error : t('cardCancelled')}
            </Banner>
          )}
          {allowTip && (
          <div className="pos-group">
            <span className="oe-label">{t('tip')}</span>
            <Chips>
              <Chip active={customTip === null && tip === 0} onClick={() => { setCustomTip(null); setTip(0); }}>
                {t('tipNone')}
              </Chip>
              {roundUpTip > 0 && (
                <Chip
                  active={customTip === null && tip === roundUpTip}
                  onClick={() => { setCustomTip(null); setTip(roundUpTip); }}
                >
                  {t('tipRoundUp', { amount: formatPrice(moneyDue + roundUpTip) })}
                </Chip>
              )}
              {TIP_PRESETS.map((preset) => (
                <Chip
                  key={preset}
                  active={customTip === null && tip === preset}
                  onClick={() => { setCustomTip(null); setTip(preset); }}
                >
                  {`+${formatPrice(preset)}`}
                </Chip>
              ))}
              <Chip active={customTip !== null} onClick={() => setCustomTip(customTip ?? '')}>
                {t('tipCustom')}
              </Chip>
            </Chips>
            {customTip !== null && (
              <input
                className="oe-input pos-tipinput"
                inputMode="decimal"
                aria-label={t('tipCustomLabel', { currency: currency.symbol })}
                placeholder={t('tipCustomLabel', { currency: currency.symbol })}
                value={customTip}
                onChange={(e) => {
                  setCustomTip(e.target.value);
                  // Karte: genau auf Cent, auch in CHF (nur Bargeld wird gerundet).
                  setTip(parseCustomTip(e.target.value));
                }}
              />
            )}
          </div>
          )}
          <Prompt
            icon="contactless"
            title={t('cardReadyTitle')}
            text={t('cardWaitText', { amount: formatPrice(cardTotal) })}
          />
        </>
      );
    }
  } else if (method === 'discount' && discount) {
    right = manual ? (
      <>
        <div className="oe-given">
          <span className="oe-label">{t('discountManualFor', { name: manual.name })}</span>
          <b>{manualValue ? formatPrice(parseInt(manualValue, 10) / 100) : ''}</b>
        </div>
        {manualOffStep && (
          <p className="pos-hint" role="alert">
            {tApiErrors('AMOUNT_NOT_ON_STEP', { step: formatPrice(currency.roundingStep) })}
          </p>
        )}
        <Keypad
          keys={['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'backspace']}
          onKey={pressManual}
          labels={{ backspace: t('backspace') }}
          aria-label={t('keypad')}
        />
        <div className="pos-row">
          <Button variant="ghost" onClick={() => setManual(null)}>
            {t('back')}
          </Button>
          <Button variant="secondary" className="oe-grow" disabled={!manualValue || manualOffStep} onClick={confirmManual}>
            <Icon name="check" />
            {t('discountApply')}
          </Button>
        </div>
      </>
    ) : (
      <div className="pos-group">
        <span className="oe-label">{t('discountChoose')}</span>
        <Chips>
          {discount.vouchers.map((voucher) => {
            const used =
              !voucher.allowMultiplePerOrder && discount.applied.some((a) => a.id === voucher.id);
            return (
              <Chip key={voucher.id} className="pos-chip" active={used} disabled={used} onClick={() => applyVoucher(voucher)}>
                {used && <Icon name="check" />}
                {voucher.name}
                <span className="pos-chip__price">
                  {voucher.type === 'manual' ? t('discountManual') : `-${formatPrice(Number(voucher.amount ?? 0))}`}
                </span>
              </Chip>
            );
          })}
        </Chips>
      </div>
    );
  }

  return (
    <PosSheet
      open={open}
      onClose={onClose}
      dismissible={!locked}
      size="pay"
      icon="receipt"
      title={title}
      subtitle={subtitle}
      footer={
        <>
          <Button variant="ghost" disabled={locked} onClick={onClose}>
            {t('back')}
          </Button>
          {primary}
        </>
      }
    >
      <div className="pos-pay">
        <div className="pos-pay__l">
          <div className="oe-due">
            <span className="oe-label">{t('due')}</span>
            <b className="oe-due__amount">{formatPrice(amount)}</b>
            {pfandIncluded > 0 && <small>{t('inclPfand', { amount: formatPrice(pfandIncluded) })}</small>}
            {cashInput && Math.abs(cashRounding) >= 0.005 && (
              <small className="pos-pay__rounding">
                {t('cashRounded', { amount: formatPrice(cashMoneyDue), rounding: formatPrice(cashRounding) })}
              </small>
            )}
            {tokenCents > 0 && (
              <small className="pos-pay__tokens">
                {t('tokensApplied', { amount: formatPrice(Math.min(tokenCents / 100, amount)) })}
                {' · '}
                <b>{t('tokensRestShort', { amount: formatPrice(moneyDue) })}</b>
              </small>
            )}
          </div>
          {discount && discount.applied.length > 0 && (
            <Chips className="pos-applied">
              {discount.applied.map((voucher) => (
                <Chip
                  key={voucher.uid}
                  active
                  onRemove={locked ? undefined : () => discount.onRemove(voucher.uid)}
                  removeLabel={t('discountRemove', { name: voucher.name })}
                >
                  {voucher.name} {`-${formatPrice(voucher.amount)}`}
                </Chip>
              ))}
            </Chips>
          )}
          {amount > 0 && !unsaved && methodOptions.length > 0 && (
            <ChoiceGroup
              options={methodOptions.map((o) => ({ ...o, disabled: locked || o.disabled }))}
              value={method}
              onChange={(id) => {
                setMethod(id);
                if (id !== 'discount') setManual(null);
              }}
              layout={compact ? 'row' : 'stack'}
              aria-label={t('methods')}
            />
          )}
          {onSplit && !locked && (
            <Button variant="ghost" size="sm" className="pos-pay__split" onClick={onSplit}>
              <Icon name="split" />
              {t('split')}
            </Button>
          )}
        </div>
        <div className="pos-pay__r">
          {quoteError && !unsaved && (
            <Banner tone="danger" icon={<Icon name="alert" />} title={quoteError}>
              {onRetryQuote && (
                <Button variant="secondary" size="sm" onClick={onRetryQuote}>
                  <Icon name="refresh" />
                  {t('quoteRetry')}
                </Button>
              )}
            </Banner>
          )}
          {right ??
            (amount > 0 && !method ? (
              <Banner tone="warn" icon={<Icon name="alert" />} title={t('cashlessNoMethodTitle')}>
                {card === 'sumup_test' ? t('cashlessNoMethodTest') : t('cashlessNoMethodText')}
              </Banner>
            ) : null)}
        </div>
      </div>
    </PosSheet>
  );
}
