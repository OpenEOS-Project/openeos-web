'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { deviceApi } from '@/lib/api-client';
import type { CurrencyDefinition } from '@/lib/money/types';
import { discountSplit, payableDue, roundedPayable } from '../utils/checkout-money';
import type { CheckoutTotals } from './use-pos-checkout';

interface PayableDue {
  /** Zahlbetrag (ohne Trinkgeld), den das Kassieren-Blatt zeigt und kassiert. */
  due: number;
  /** Offene Bestellungen, deren Betrag noch fehlt oder nicht geholt werden konnte: nicht kassieren. */
  blocked: boolean;
  error: boolean;
  /** Fehler der Abfrage (für `apiErrorMessage`). */
  errorObject: unknown;
  refetch: () => void;
  /** Bar: die API nannte `params.due` (PAYABLE_TOTAL_MISMATCH) — dieser Betrag gilt jetzt. */
  applyMismatch: (due: number) => void;
}

/**
 * Zahlbetrag fürs Kassieren. Offene Bestellungen: die Kasse rechnet ihn nicht
 * selbst, sondern fragt ihn ab (`POST /device-api/orders/quote`, bucht nichts)
 * und kassiert genau diesen Betrag (Rabatt von hinten verteilt, jede
 * Bestellung neu gerundet). Der Rabatt geht zuerst auf neue Positionen
 * (`discountSplit`), nur der Rest in die Abfrage. Ohne offene Bestellungen
 * rechnet die Kasse lokal (`checkoutTotals`). Gemischt (neue Positionen und
 * offene) ist es eine Schätzung — siehe `payableDue`.
 */
export function usePayableDue({
  open,
  totals,
  currency,
}: {
  open: boolean;
  totals: CheckoutTotals;
  currency: CurrencyDefinition;
}): PayableDue {
  const hasOpen = totals.openOrderIds.length > 0;
  const { forOpen } = discountSplit(totals.discount, totals.goods, totals.hasNewItems);
  const quote = useQuery({
    queryKey: ['device-pay-quote', totals.openOrderIds, forOpen],
    queryFn: () =>
      deviceApi.quoteOrders({
        orderIds: totals.openOrderIds,
        ...(forOpen > 0 ? { discountAmount: forOpen } : {}),
      }),
    enabled: open && hasOpen,
    // Jede Abfrage ist frisch: ein alter Betrag darf nie kassiert werden.
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const signature = JSON.stringify([totals.openOrderIds, forOpen, totals.goods, totals.pfand, totals.discount]);
  const [override, setOverride] = useState<{ signature: string; due: number } | null>(null);
  useEffect(() => {
    if (!open) setOverride(null);
  }, [open]);
  const activeOverride = override && override.signature === signature ? override.due : null;

  const quoted = quote.data?.data?.due ?? null;
  const computed = payableDue({
    currency,
    goods: totals.goods,
    pfand: totals.pfand,
    discount: totals.discount,
    hasNewItems: totals.hasNewItems,
    quotedOpen: hasOpen ? quoted : null,
    hasOpen,
  });

  return {
    // Solange die Abfrage läuft, nur eine gerundete Schätzung (nicht kassierbar: `blocked`);
    // nie der ungerundete lokale Betrag.
    due: activeOverride ?? computed ?? roundedPayable(totals.due, currency),
    blocked: hasOpen && activeOverride === null && (quote.isPending || quote.isError || quote.isFetching),
    error: hasOpen && activeOverride === null && quote.isError,
    errorObject: quote.error,
    refetch: () => void quote.refetch(),
    applyMismatch: (due) => setOverride({ signature, due }),
  };
}
