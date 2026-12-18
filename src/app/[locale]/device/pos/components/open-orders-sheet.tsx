'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Checkbox, EmptyState, Icon, Spinner } from '@openeos/ui';
import { useDeviceServerQuote } from '@/hooks/use-server-quote';
import { useDeviceApiErrorMessage } from '@/hooks/use-api-error-message';
import { useFormatPrice } from '@/hooks/use-format-price';
import { deviceTablesApi } from '@/lib/device-tables-api';
import { canCompleteOrder, itemsInProduction } from '@/lib/operating-mode';
import { testCheckout, type PosCardMode } from '@/utils/pos-card-mode';
import { errorReason } from '../hooks/use-pos-checkout';
import { useOpenOrders } from '../hooks/use-open-orders';
import { cashRounding, chargeTargetIds, isCashPaymentMethod } from '../utils/checkout-money';
import { remainingOf } from '../utils/tables';
import type { Order } from '@/types/order';
import type { DoneInfo } from './done-sheet';
import { reportTse } from '../hooks/use-pos-tse';
import type { TseReceiptView } from '@/types/tse';
import { PaySheet, type PayResult } from './pay-sheet';
import { batchPaymentFields, cashChangeOf, paymentMethodOf } from '../utils/pay-result';
import { useDeviceCurrency } from '@/hooks/use-device-currency';
import { PosSheet } from './pos-sheet';
import { usePosToast } from './pos-toast';

interface OpenOrdersSheetProps {
  isOpen: boolean;
  onClose: () => void;
  eventId: string | null;
  card: PosCardMode;
  disabled?: boolean;
  onSplit: () => void;
  onPaid: (info: DoneInfo) => void;
  /**
   * „Nur Bons“: keine Auswahl und kein Kassieren — jede Bestellung
   * wird bei der Ausgabe mit „Abgeholt“ abgeschlossen.
   */
  orderOnly?: boolean;
  /** Veranstaltung im Testmodus (Rückfall, wenn Bestellungen kein `isTest` tragen). */
  testMode?: boolean;
}

/**
 * Offene Bestellungen ohne Tisch (Theke/To-go, Modus „Offene Rechnungen“):
 * Auswahl einer oder mehrerer Bestellungen und gemeinsam in einer
 * Sammelzahlung kassieren, oder Rechnung teilen.
 */
export function OpenOrdersSheet({
  isOpen,
  onClose,
  eventId,
  card,
  disabled,
  onSplit,
  onPaid,
  orderOnly = false,
  testMode = false,
}: OpenOrdersSheetProps) {
  const t = useTranslations('pos.openTabs');
  const tPay = useTranslations('pos.pay');
  const tTables = useTranslations('pos.tables');
  const formatPrice = useFormatPrice();
  const currency = useDeviceCurrency();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const toast = usePosToast();
  const apiErrorMessage = useDeviceApiErrorMessage();
  // `requestId`/`expectedTotal` nur, wenn die API sie kennt (`payment-quote`).
  const serverQuote = useDeviceServerQuote();
  const { orders, isLoading } = useOpenOrders(eventId, { kind: 'counter' }, isOpen);

  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [completing, setCompleting] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) setExcluded(new Set());
  }, [isOpen]);

  const selected = orders.filter((o) => !excluded.has(o.id) && remainingOf(o) > 0);
  const total = selected.reduce((sum, o) => sum + remainingOf(o), 0);

  const toggle = (id: string) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const invalidate = () => {
    for (const key of ['device-open-orders', 'device-table-status', 'device-order-history']) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  /** „Nur Bons“: abgeholt → abgeschlossen (ohne Zahlung). */
  const complete = async (orderId: string) => {
    setCompleting(orderId);
    try {
      await deviceTablesApi.completeOrders([orderId]);
      toast(t('pickedUpDone'));
    } catch (error) {
      toast(apiErrorMessage(error), 'danger');
    } finally {
      setCompleting(null);
      invalidate();
    }
  };

  if (orderOnly) {
    return (
      <PosSheet
        open={isOpen}
        onClose={onClose}
        size="wide"
        icon="orders"
        title={t('titleOrderOnly')}
        subtitle={orders.length > 0 ? `${orders.length} ${t('orders', { count: orders.length })}` : undefined}
      >
        {isLoading ? (
          <div className="pos-center">
            <Spinner />
          </div>
        ) : orders.length === 0 ? (
          <EmptyState icon={<Icon name="orders" />} title={t('noOpenOrders')} description={t('noOpenOrdersDescription')} />
        ) : (
          <ul className="pos-list">
            {orders.map((order) => {
              const items = (order.items ?? []).filter((item) => item.status !== 'cancelled');
              const inProduction = itemsInProduction(items).reduce((n, i) => n + i.quantity, 0);
              const ready = canCompleteOrder(order);
              return (
                <li key={order.id} className="pos-hist is-open">
                  <div className="pos-hist__hd">
                    <span className="pos-hist__main">
                      <span className="pos-hist__badges">
                        <b>#{order.dailyNumber || order.orderNumber}</b>
                        {order.customerName && <span>{order.customerName}</span>}
                      </span>
                      <small>{ready ? t('readyForPickup') : t('inProduction', { count: inProduction })}</small>
                    </span>
                    <Button
                      variant={ready ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={!ready || disabled || completing !== null}
                      loading={completing === order.id}
                      onClick={() => void complete(order.id)}
                    >
                      {completing !== order.id && <Icon name="check" />}
                      {t('pickedUp')}
                    </Button>
                  </div>
                  {items.length > 0 && (
                    <ul className="pos-hist__items">
                      {items.map((item) => (
                        <li key={item.id}>
                          <span>
                            {item.quantity}x {item.productName}
                          </span>
                          <span>{tTables(item.status === 'ready' ? 'statusReady' : item.status === 'delivered' ? 'statusDelivered' : 'statusSent')}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PosSheet>
    );
  }

  const pay = async (result: PayResult) => {
    // „Erneut speichern“ bucht die Bestellungen der Belastung (am Ergebnis
    // gespeichert), nicht die aktuelle Auswahl: nach einer gebuchten Karte ohne
    // Antwort sehen sie lokal bezahlt aus und fehlen in der Auswahl.
    const paidIds = chargeTargetIds(result, selected.map((o) => o.id));
    // Bargeld: je Bestellung auf den Schritt gerundet (CHF 0.05), sonst genau.
    // Mit Abfrage (`serverQuote`) steht der kassierte Betrag am Ergebnis.
    const method = paymentMethodOf(result);
    const exactRounding = cashRounding(
      selected.map((o) => remainingOf(o)),
      Math.round((result.tokenValue ?? 0) * 100),
      method,
      currency,
    );
    const charged = result.payableDue ?? Math.round((total + exactRounding) * 100) / 100;
    const roundingCents = Math.round((charged - total) * 100);
    const rounding =
      isCashPaymentMethod(method) && Math.abs(roundingCents) * 2 <= Math.round(currency.roundingStep * 100)
        ? roundingCents / 100
        : 0;
    let bookedOrders: Order[] = [];
    let tse: TseReceiptView[] = [];
    try {
      // Alles oder nichts: eine Sammelzahlung statt einer Schleife je Bestellung.
      const batch = await deviceTablesApi.payBatch({
        orderIds: paidIds,
        ...batchPaymentFields(result, { serverQuote }),
      });
      tse = reportTse((batch.data?.payments ?? []).map((p) => p.tse));
      bookedOrders = batch.data?.orders ?? [];
    } catch (error) {
      toast(errorReason(error) === 'ORDER_ALREADY_PAID' ? tTables('alreadyPaidOrders') : apiErrorMessage(error), 'danger');
      invalidate();
      throw error;
    }
    invalidate();
    setPaying(false);
    onClose();
    // Positionen der gebuchten Bestellungen: lokal, sonst (Wiederholung) aus der Antwort.
    const local = selected.filter((o) => paidIds.includes(o.id));
    const paidOrders = local.length === paidIds.length || bookedOrders.length === 0 ? local : bookedOrders;
    onPaid({
      orderIds: paidIds,
      orderNumber: paidOrders.length === 1 ? paidOrders[0].orderNumber : null,
      amount: charged,
      method: result.method,
      change: cashChangeOf(result, charged),
      rounding,
      tokenValue: result.tokenValue,
      tip: result.tip,
      lines: paidOrders.flatMap((order) =>
        (order.items ?? [])
          .filter((item) => item.status !== 'cancelled')
          .map((item) => ({
            qty: `${item.quantity}x`,
            name: item.productName,
            total: formatPrice(Number(item.totalPrice)),
          })),
      ),
      pfand: 0,
      discount: 0,
      time: new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),      tse,
    });
  };

  return (
    <>
      <PosSheet
        open={isOpen}
        onClose={onClose}
        size="wide"
        icon="orders"
        title={t('title')}
        subtitle={orders.length > 0 ? `${orders.length} ${t('orders', { count: orders.length })}` : undefined}
        footer={
          orders.length > 0 ? (
            <>
              <Button variant="ghost" onClick={onSplit}>
                <Icon name="split" />
                {tPay('split')}
              </Button>
              <Button
                variant="primary"
                size="lg"
                className="oe-grow"
                disabled={total <= 0 || disabled}
                onClick={() => setPaying(true)}
              >
                <Icon name="receipt" />
                {tPay('checkoutAmount', { amount: formatPrice(total) })}
              </Button>
            </>
          ) : undefined
        }
      >
        {isLoading ? (
          <div className="pos-center">
            <Spinner />
          </div>
        ) : orders.length === 0 ? (
          <EmptyState icon={<Icon name="receipt" />} title={t('noOpenTabs')} description={t('noOpenTabsDescription')} />
        ) : (
          <ul className="pos-list">
            {orders.map((order) => {
              const items = (order.items ?? []).filter((item) => item.status !== 'cancelled');
              const checked = !excluded.has(order.id);
              return (
                <li key={order.id} className={checked ? 'pos-hist is-open' : 'pos-hist'}>
                  <label className="pos-hist__hd">
                    <Checkbox checked={checked} onChange={() => toggle(order.id)} />
                    <span className="pos-hist__main">
                      <span className="pos-hist__badges">
                        <b>#{order.dailyNumber || order.orderNumber}</b>
                        {order.tableNumber && (
                          <span>
                            {t('table')} {order.tableNumber}
                          </span>
                        )}
                        {order.customerName && <span>{order.customerName}</span>}
                      </span>
                      {Number(order.paidAmount) > 0 && (
                        <small>{t('partlyPaid', { amount: formatPrice(Number(order.paidAmount)) })}</small>
                      )}
                    </span>
                    <span className="pos-hist__sum">
                      <b>{formatPrice(remainingOf(order))}</b>
                    </span>
                  </label>
                  {items.length > 0 && (
                    <ul className="pos-hist__items">
                      {items.map((item) => (
                        <li
                          key={item.id}
                          className={(item.paidQuantity || 0) >= item.quantity ? 'is-cancelled' : undefined}
                        >
                          <span>
                            {item.quantity}x {item.productName}
                          </span>
                          <span>{formatPrice(Number(item.totalPrice))}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PosSheet>

      <PaySheet
        open={paying}
        onClose={() => setPaying(false)}
        title={t('title')}
        subtitle={`${selected.length} ${t('orders', { count: selected.length })}`}
        amount={total}
        cashParts={selected.map((o) => remainingOf(o))}
        card={card}
        onPay={pay}
        disabled={disabled}
        testMode={testCheckout(selected, testMode)}
        chargeOrderIds={selected.map((o) => o.id)}
      />
    </>
  );
}
