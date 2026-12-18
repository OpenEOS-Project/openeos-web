'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { useDeviceApiErrorMessage } from '@/hooks/use-api-error-message';
import { notifyCustomerDisplayOrderCompleted } from '@/hooks/use-customer-display-broadcast';
import { useDeviceCurrency } from '@/hooks/use-device-currency';
import { useFormatPrice } from '@/hooks/use-format-price';
import { deviceApi } from '@/lib/api-client';
import { deviceTablesApi } from '@/lib/device-tables-api';
import {
  cartItemsTotal,
  cartPfandOffset,
  cartPfandTotal,
  useCartStore,
  type CartContents,
} from '@/stores/cart-store';
import { ApiException } from '@/types/api';
import type { CreateOrderData, Order } from '@/types/order';
import type { PaymentsBatchData, PaymentsBatchResponse, PosTableContext } from '@/types/table';
import { uuidV4 } from '@/utils/uuid';
import type { DoneInfo } from '../components/done-sheet';
import type { PayResult } from '../components/pay-sheet';
import { usePosToast } from '../components/pos-toast';
import { billOf, contextId, remainingOf } from '../utils/tables';
import { batchPaymentFields, cashChangeOf, paymentMethodOf } from '../utils/pay-result';
import {
  cartDiscount,
  cashRounding,
  chargeTargetIds,
  checkoutDue,
  checkoutParts,
  createAndPayFields,
  discountLimit,
  mismatchNotice,
  isCashPaymentMethod,
  payErrorAction,
  settledFromBatch,
  settledFromOrder,
  tabDue,
} from '../utils/checkout-money';
import type { CurrencyDefinition } from '@/lib/money/types';
import { reportTse } from './use-pos-tse';
import type { TseReceiptView } from '@/types/tse';

/** Kennzeichnung einer To-go-Bestellung (F3: Notiz statt eigenem Abholtyp). */
export const TOGO_NOTE = 'To-go';

/** Laufende Anfrage (Senden/Kassieren): gleiche Inhalte → gleiche `clientRequestId`. */
const REQUEST_KEY = 'openeos-pos-request';

interface CheckoutContext {
  eventId: string | null;
  /**
   * Wirksamer Kassiermodus (Veranstaltung, sonst Organisation, sonst
   * `immediate`). Nur `tab` kennt „Senden“ (unbezahlte Bestellung, F8).
   */
  orderingMode: 'immediate' | 'tab';
  /** Wofür gebucht wird (an Theken-Geräten immer `counter`). */
  context: PosTableContext;
  chargePfand: boolean;
  /** Offene Bestellungen des Tisches (sonst leer). */
  sentOrders: Order[];
  /** „Tisch {label}“, „Theke“, „To-go“ — Kopf des Bons. */
  contextLabel: string;
  /** Tisch unbekannt/Pflicht (API): „Tisch wählen“ öffnen, Warenkorb mitnehmen. */
  onTableInvalid: () => void;
  /** „Nur Bons“: Senden meldet die Bestellnummer (Abholung). */
  orderOnly?: boolean;
  /**
   * Bar: die API meldet einen anderen Zahlbetrag (PAYABLE_TOTAL_MISMATCH,
   * nichts gebucht). Bekommt den neuen Betrag (vor Marken und Trinkgeld),
   * damit das Kassieren-Blatt ihn zeigt.
   */
  onTotalMismatch?: (due: number) => void;
  /**
   * Die API meldet `payment-quote`: Zahlungen tragen `requestId` und
   * `expectedTotal`, ein Rabatt darf mit Rundung auch offene Bestellungen
   * mindern. Ohne: Zahlung wie vorher.
   */
  serverQuote: boolean;
}

export interface CheckoutTotals {
  /**
   * Zu zahlen: offene Bestellungen + Warenkorb − Rabatt, centgenau. Bargeld
   * rundet das Kassieren-Blatt je Bestellung (`cashParts`, `methodDue`). Mit
   * Abfrage der API (`serverQuote`, nur außerhalb des Euro) und offenen
   * Bestellungen nur eine Schätzung: den Betrag nennt die Abfrage (`payableDue`).
   */
  due: number;
  /**
   * Genaue Beträge je Bestellung in der Reihenfolge der Zahlung (offene,
   * die neue zuletzt), Rabatt verteilt wie die API. Summe = `due`.
   */
  cashParts: number[];
  /** Netto-Pfand der ungesendeten Positionen. */
  pfand: number;
  /** Angewandter Rabatt (gedeckelt wie die API rechnet). */
  discount: number;
  sentOpen: number;
  openOrderIds: string[];
  /** Warenwert der ungesendeten Positionen (ohne Pfand). */
  goods: number;
  hasNewItems: boolean;
}

/**
 * Summen fürs Kassieren (Spezifikation §5.2.3). Ohne gesendete Bestellungen
 * `getPayableTotal()` des Warenkorbs; mit ihnen darf ein Rabatt auch deren
 * Positionen (ohne Pfand) mindern. Centgenau — Bargeld rundet erst das
 * Kassieren-Blatt (CHF 0.05, nur Bar) bzw. die Abfrage der API.
 */
export function checkoutTotals(
  cart: CartContents,
  chargePfand: boolean,
  sentOrders: Order[],
  currency: CurrencyDefinition,
): CheckoutTotals {
  const bill = billOf(sentOrders);
  const itemsTotal = cartItemsTotal(cart.items);
  const pfand = chargePfand
    ? Math.max(cartPfandTotal(cart.items) - cartPfandOffset(cart.items, cart.pfandReturns).convertedSum, 0)
    : 0;
  const requested = cart.appliedVouchers.reduce((sum, v) => sum + v.amount, 0);
  const discount = Math.min(requested, discountLimit(itemsTotal, bill.sentDiscountable, currency));
  const hasOpen = bill.openOrderIds.length > 0;
  const due = hasOpen
    ? tabDue({ sentOpen: bill.sentOpen, goods: itemsTotal, pfand, discount })
    : checkoutDue({ goods: itemsTotal, pfand, discount });
  const byId = new Map(sentOrders.map((o) => [o.id, o]));
  const cashParts = checkoutParts({
    open: bill.openOrderIds.map((id) => {
      const order = byId.get(id)!;
      const remaining = remainingOf(order);
      return {
        remaining,
        discountable: Math.max(0, Math.min(remaining, Number(order.subtotal) - Number(order.discountAmount || 0))),
      };
    }),
    fresh: cart.items.length > 0 ? itemsTotal + pfand : null,
    freshDiscountable: itemsTotal,
    discount,
  });
  return {
    due,
    cashParts,
    pfand,
    discount,
    sentOpen: bill.sentOpen,
    openOrderIds: bill.openOrderIds,
    goods: itemsTotal,
    hasNewItems: cart.items.length > 0,
  };
}

export function errorReason(error: unknown): string | null {
  if (!(error instanceof ApiException)) return null;
  return error.reason || error.code || null;
}

/**
 * `clientRequestId` je Inhalt: Solange Warenkorb und Kontext gleich sind,
 * bleibt die ID gleich — auch über ein Neuladen (sessionStorage). So legt
 * eine Wiederholung nach Netzfehler keine zweite Bestellung an.
 */
function requestIdFor(signature: string): string {
  try {
    const raw = window.sessionStorage.getItem(REQUEST_KEY);
    const stored = raw ? (JSON.parse(raw) as { signature: string; id: string }) : null;
    if (stored?.signature === signature) return stored.id;
    const id = uuidV4();
    window.sessionStorage.setItem(REQUEST_KEY, JSON.stringify({ signature, id }));
    return id;
  } catch {
    return uuidV4();
  }
}

function clearRequestId() {
  try {
    window.sessionStorage.removeItem(REQUEST_KEY);
  } catch {
    // Speicher gesperrt: nichts zu tun
  }
}

/**
 * Senden und Kassieren. Senden legt eine unbezahlte Bestellung an (nur
 * Modus `tab`). Kassieren legt ungesendete Positionen zusammen mit der
 * Zahlung an — Bestellung und Zahlung in einer Transaktion, offene
 * Bestellungen des Kontexts zahlen mit (`POST /device-api/orders` mit
 * `payment`); ohne ungesendete Positionen bucht es die offenen
 * Bestellungen als Sammelzahlung (`payments/batch`). So entsteht beim
 * Kassieren nie eine unbezahlte Bestellung, und Küche und Stationen
 * bekommen erst nach der Zahlung etwas. Karte: erst das Geld am
 * Lesegerät, dann die Bestellung.
 */
export function usePosCheckout({
  eventId,
  orderingMode,
  context,
  chargePfand,
  sentOrders,
  contextLabel,
  onTableInvalid,
  orderOnly = false,
  onTotalMismatch,
  serverQuote,
}: CheckoutContext) {
  const t = useTranslations('pos');
  const tApiErrors = useTranslations('apiErrors');
  const locale = useLocale();
  const formatPrice = useFormatPrice();
  const currency = useDeviceCurrency();
  const queryClient = useQueryClient();
  const toast = usePosToast();
  const apiErrorMessage = useDeviceApiErrorMessage();
  const [isSending, setIsSending] = useState(false);

  /** Positionen für die API; mit Pfand verrechnete Einheiten gehen als Nachfüllen. */
  const buildItems = () => {
    const cart = useCartStore.getState();
    const offsetByItem = chargePfand ? cart.getPfandOffset().byItem : {};
    return cart.items.flatMap((item) => {
      const base = {
        productId: item.product.id,
        ...(item.notes ? { notes: item.notes } : {}),
        ...(item.kitchenNotes ? { kitchenNotes: item.kitchenNotes } : {}),
        ...(item.selectedOptions.length > 0 ? { selectedOptions: item.selectedOptions } : {}),
      };
      if (!chargePfand || !item.pfandType) return [{ ...base, quantity: item.quantity }];
      const refillUnits = Math.min(item.refillCount + (offsetByItem[item.id] || 0), item.quantity);
      const depositUnits = item.quantity - refillUnits;
      const lines: Array<typeof base & { quantity: number; isRefill?: boolean }> = [];
      if (depositUnits > 0) lines.push({ ...base, quantity: depositUnits });
      if (refillUnits > 0) lines.push({ ...base, quantity: refillUnits, isRefill: true });
      return lines;
    });
  };

  const createOrder = async (discount: number, payment?: CreateOrderData['payment']): Promise<Order> => {
    if (!eventId) throw new Error('No event selected');
    const cart = useCartStore.getState();
    const items = buildItems();
    const reason = cart.appliedVouchers.map((v) => v.name).join(', ');
    // Nur der Inhalt zählt (nicht, ob gesendet oder kassiert wird): eine
    // Wiederholung nach Fehler bekommt dieselbe Bestellung zurück.
    const signature = JSON.stringify({
      eventId,
      context: contextId(context),
      items,
      vouchers: cart.appliedVouchers.map((v) => [v.id, v.amount]),
    });
    const response = await deviceApi.createOrder({
      eventId,
      source: 'pos',
      clientRequestId: requestIdFor(signature),
      ...(context.kind === 'table'
        ? {
            fulfillmentType: 'table_service' as const,
            tableNumber: context.label,
            ...(context.tableId ? { tableId: context.tableId } : {}),
          }
        : {
            fulfillmentType: 'counter_pickup' as const,
            ...(context.kind === 'togo' ? { notes: TOGO_NOTE } : {}),
          }),
      items,
      ...(discount > 0 ? { discountAmount: discount, discountReason: reason } : {}),
      ...(payment ? { payment } : {}),
    });
    return response.data;
  };

  const invalidate = () => {
    for (const key of ['device-open-orders', 'device-table-status', 'device-order-history', 'device-orders']) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
    queryClient.invalidateQueries({ queryKey: ['device-products', eventId] });
  };

  /** Neue Positionen sind jetzt eine Bestellung auf dem Server. */
  const clearSent = () => {
    useCartStore.getState().clearCart();
    clearRequestId();
  };

  const handleTableError = (error: unknown) => {
    const reason = errorReason(error);
    if (reason === 'TABLE_NOT_FOUND' || reason === 'TABLE_REQUIRED') onTableInvalid();
  };

  /** „Senden“ (Modus `tab`): unbezahlte Bestellung an Küche und Theke. */
  const send = async () => {
    // „Sofort kassieren“: nie unbezahlt an die Küche (F8, die API lehnt es ab).
    if (orderingMode !== 'tab') return;
    const cart = useCartStore.getState();
    const count = cart.getItemCount();
    setIsSending(true);
    try {
      // Rabatt gedeckelt wie beim Kassieren (CHF: auf dem Schritt, sonst 400 AMOUNT_NOT_ON_STEP).
      const order = await createOrder(cartDiscount(cart, currency));
      clearSent();
      invalidate();
      notifyCustomerDisplayOrderCompleted('tab', order.orderNumber || order.dailyNumber?.toString() || null);
      const number = order.dailyNumber ?? order.orderNumber;
      toast(orderOnly && number ? t('orderOnly.sent', { number: String(number) }) : t('cartV2.sent', { count }));
    } catch (error) {
      handleTableError(error);
      toast(apiErrorMessage(error), 'danger');
    } finally {
      setIsSending(false);
    }
  };

  /**
   * Kassieren des Kontexts; liefert die Daten für das Abschluss-Blatt.
   * `payableDue` ist der Betrag, den das Blatt zeigte und kassierte (ohne
   * Trinkgeld): die Abfrage der API für offene Bestellungen, sonst lokal
   * (`checkoutDue`). Er steckt in `result.expectedTotal`.
   */
  const pay = async (result: PayResult, payableDue: number): Promise<DoneInfo> => {
    const cart = useCartStore.getState();
    const local = checkoutTotals(cart, chargePfand, sentOrders, currency);
    // Eine Wiederholung („Erneut speichern“, auch nach Neuladen) bucht die beim
    // Start gespeicherten Bestellungen und den gespeicherten Betrag — lokal
    // sehen sie nach einem gebuchten, aber unbeantworteten Versuch bezahlt aus
    // und die API würde nie gefragt (`replayed` käme nie zurück).
    const totals = {
      ...local,
      due: result.payableDue ?? payableDue,
      openOrderIds: chargeTargetIds(result, local.openOrderIds),
    };
    const hasOpen = totals.openOrderIds.length > 0;
    const sentLines = sentOrders.flatMap((order) =>
      (order.items ?? [])
        .filter((item) => item.status !== 'cancelled' && item.quantity - (item.paidQuantity || 0) > 0)
        .map((item) => {
          const open = item.quantity - (item.paidQuantity || 0);
          return {
            qty: `${open}x`,
            name: item.productName,
            total: formatPrice((Number(item.totalPrice) / Math.max(item.quantity, 1)) * open),
          };
        }),
    );
    // Rundung nur bei Bargeld (CHF 0.05, je Bestellung wie die API). Mit
    // Abfrage (`serverQuote`) ist sie im Betrag der API schon enthalten: dann
    // nur die Differenz zum genauen Betrag (Anzeige im Abschluss-Blatt).
    const method = paymentMethodOf(result);
    const stepCents = Math.round(currency.roundingStep * 100);
    const quotedRounding = Math.round((totals.due - local.due) * 100);
    const rounding = serverQuote
      ? isCashPaymentMethod(method) && result.payableDue === undefined && Math.abs(quotedRounding) * 2 <= stepCents
        ? quotedRounding / 100
        : 0
      : cashRounding(local.cashParts, Math.round((result.tokenValue ?? 0) * 100), method, currency);
    // Was der Gast zahlt: mit Abfrage genau ihr Betrag, sonst bei Bargeld gerundet.
    const paidDue = serverQuote ? totals.due : (Math.round(totals.due * 100) + Math.round(rounding * 100)) / 100;
    const snapshot: DoneInfo = {
      orderIds: [],
      orderNumber: null,
      amount: paidDue,
      method: result.method,
      change: cashChangeOf(result, paidDue),
      // Ueberzahlung mit Marken wird Trinkgeld (der Server bucht es so).
      tip: result.tip + (result.tokenExcessAsTip ? Math.max(0, (result.tokenValue ?? 0) - totals.due) : 0),
      tokenValue: result.tokenValue,
      lines: [
        ...sentLines,
        ...cart.items.map((item) => ({
          qty: `${item.quantity}x`,
          name: item.product.name,
          total: formatPrice(item.unitPrice * item.quantity),
        })),
      ],
      pfand: totals.pfand,
      discount: totals.discount,
      rounding,
      time: new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
    };

    const charged = totals.due > 0 && result.method !== 'free';
    const reason = cart.appliedVouchers.map((v) => v.name).join(', ');
    // Sammelzahlung: mit `requestId` und `expectedTotal` (nur mit `payment-quote`).
    const payment: Omit<PaymentsBatchData, 'orderIds'> = {
      ...batchPaymentFields(result, { serverQuote }),
      // Mit offenen Bestellungen läuft der Rabatt über die Zahlung (über alle verteilt).
      ...(hasOpen && totals.discount > 0
        ? { discountAmount: Math.round(totals.discount * 100) / 100, discountReason: reason }
        : {}),
    };
    // Anlegen mit Zahlung: `expectedTotal` ja, `requestId` nein (die API lehnt
    // das Feld ab); Idempotenz ist dort die `clientRequestId` der Bestellung.
    const createPayment = createAndPayFields(payment);

    const failed = (error: unknown) => {
      invalidate();
      const action = payErrorAction(errorReason(error));
      if (action === 'refresh-total' && error instanceof ApiException) {
        // Bar, nichts gebucht: der Betrag der API gilt — das Blatt zeigt ihn.
        // Der Hinweis nennt dieselben Beträge wie das Blatt (nicht die rohen params).
        const notice = mismatchNotice(error.params, result);
        if (notice) {
          onTotalMismatch?.(notice.due);
          toast(
            notice.expected !== null
              ? tApiErrors('PAYABLE_TOTAL_MISMATCH', {
                  due: formatPrice(notice.due),
                  expected: formatPrice(notice.expected),
                })
              : apiErrorMessage(error, t('pay.orderFailed')),
            'danger',
          );
        } else {
          toast(apiErrorMessage(error, t('pay.orderFailed')), 'danger');
        }
      } else if (action === 'abandon-retry') {
        // Die Karte ist schon für andere Bestellungen gebucht: Hinweis, kein
        // „Erneut speichern“ (das Blatt verwirft den Versuch).
        toast(apiErrorMessage(error, t('pay.orderFailed')), 'danger');
      } else if (result.method === 'sumup') {
        // Karte: Das Geld ist gebucht — Warenkorb bleibt, „Erneut speichern“
        // wiederholt mit derselben Anfrage-ID.
        toast(t('pay.unsavedTitle'), 'danger');
      } else {
        toast(
          action === 'already-paid' ? t('tables.alreadyPaid') : apiErrorMessage(error, t('pay.orderFailed')),
          'danger',
        );
      }
    };

    /** Wiederholung (`replayed`): gebuchte Beträge aus der Antwort, nicht aus lokalen Summen. */
    let settled: Partial<Pick<DoneInfo, 'amount' | 'tip' | 'change' | 'tokenValue' | 'lines'>> = {};
    let bookedOrders: Order[] = [];
    const fromReplay = (data: PaymentsBatchResponse) => {
      bookedOrders = data.orders ?? [];
      settled = {
        ...settledFromBatch(data),
        // Lokal gibt es die (inzwischen bezahlten) Bestellungen nicht mehr: Positionen aus der Antwort.
        lines: bookedOrders.flatMap((order) =>
          (order.items ?? [])
            .filter((item) => item.status !== 'cancelled')
            .map((item) => ({ qty: `${item.quantity}x`, name: item.productName, total: formatPrice(item.totalPrice) })),
        ),
      };
    };

    // 1. Ungesendete Positionen: Bestellung und Zahlung in einem Schritt —
    //    scheitert die Zahlung, gibt es auch keine Bestellung (kein
    //    Küchenbon). Offene Bestellungen des Kontexts zahlen mit.
    let created: Order | null = null;
    // TSE-Angaben der Belege (Bestellung mit Zahlung bzw. Sammelzahlung).
    const tseViews: Array<TseReceiptView | null | undefined> = [];
    if (cart.items.length > 0) {
      const withPayment = hasOpen || charged;
      try {
        created = await createOrder(
          hasOpen ? 0 : totals.discount,
          withPayment ? { ...createPayment, ...(hasOpen ? { orderIds: totals.openOrderIds } : {}) } : undefined,
        );
        tseViews.push(...(created.tseTransactions ?? []));
        if (withPayment && created.paymentReplayed === true && !hasOpen) {
          // Schon gebucht (Wiederholung): die Bestellung trägt die gebuchten Beträge.
          const booked = settledFromOrder(created);
          settled = { ...booked, change: cashChangeOf(result, booked.amount), tokenValue: result.tokenValue };
        }
        // Ältere API ohne Zahlung bei der Anlage (kein `paymentReplayed` in
        // der Antwort): die Bestellung kam unbezahlt an — dann wie früher
        // hinterher kassieren, mit `requestId`. Nur dann: eine neue API
        // liefert immer `paymentReplayed`; ein nicht „bezahlter“ Stand ist dort
        // eine gebuchte Unterdeckung (Karte) und darf nicht noch einmal gebucht werden.
        if (withPayment && created.paymentReplayed === undefined && created.paymentStatus !== 'paid') {
          const batch = await deviceTablesApi.payBatch({
            ...payment,
            orderIds: Array.from(new Set([...totals.openOrderIds, created.id])),
          });
          tseViews.push(...(batch.data?.payments ?? []).map((p) => p.tse));
          if (batch.data?.replayed) fromReplay(batch.data);
        }
      } catch (error) {
        handleTableError(error);
        failed(error);
        throw error;
      }
    } else if (hasOpen) {
      // 2. Nur offene Bestellungen (Gastbestellung, Teilzahlungsrest, `tab`):
      //    eine Sammelzahlung über alle (atomar).
      try {
        const batch = await deviceTablesApi.payBatch({ ...payment, orderIds: totals.openOrderIds });
        tseViews.push(...(batch.data?.payments ?? []).map((p) => p.tse));
        if (batch.data?.replayed) fromReplay(batch.data);
      } catch (error) {
        failed(error);
        throw error;
      }
    }

    const orderIds = Array.from(new Set([...totals.openOrderIds, ...(created ? [created.id] : [])]));

    clearSent();
    invalidate();
    const number = created ? created.orderNumber || String(created.dailyNumber) : null;
    notifyCustomerDisplayOrderCompleted('paid', number);
    const single = orderIds.length === 1;
    return {
      ...snapshot,
      ...settled,
      tse: reportTse(tseViews),
      orderIds,
      orderNumber: single
        ? (number ??
          sentOrders.find((o) => o.id === orderIds[0])?.orderNumber ??
          bookedOrders.find((o) => o.id === orderIds[0])?.orderNumber ??
          null)
        : null,
      heading: single ? null : t('tables.doneHeading', { context: contextLabel, count: orderIds.length }),
    };
  };

  return { send, pay, isSending };
}
