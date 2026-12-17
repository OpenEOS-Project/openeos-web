import { expect, test } from '@playwright/test';

import { buildSnapshot } from '@/hooks/use-customer-display-broadcast';
import { EUR_FALLBACK } from '@/lib/money/currencies';
import type { CurrencyDefinition } from '@/lib/money/types';
import { useCartStore, type CartItem } from '@/stores/cart-store';

/*
 * Kundenanzeige: der Stand hängt von der Währung nur über den Rundungsschritt
 * ab. Darum hängt die Sendung (Effekt) am Schritt, nicht am Währungsobjekt —
 * lädt die Geräte-Organisation nach, ändert sich für EUR nichts und es geht
 * keine zweite gleiche Sendung hinaus.
 */

const CHF: CurrencyDefinition = {
  code: 'CHF',
  minorUnits: 2,
  symbol: 'CHF',
  short: 'Fr.',
  ascii: 'CHF',
  roundingStep: 0.05,
  format: { decimalSeparator: '.', groupSeparator: "'", symbolFirst: true },
};

const item = {
  id: 'i',
  product: { id: 'p', name: 'Bratwurst' },
  quantity: 1,
  unitPrice: 4.34,
  selectedOptions: [],
  pfandType: null,
  refillCount: 0,
} as unknown as CartItem;

test.describe('customer display snapshot', () => {
  test.beforeEach(() => {
    useCartStore.setState({
      items: [item],
      appliedVouchers: [{ uid: 'v', id: 'v', name: 'Bon', amount: 10 }] as never,
      pfandReturns: [],
    });
  });

  const totals = (currency: Pick<CurrencyDefinition, 'roundingStep'>) => buildSnapshot(true, false, currency).totals;

  test('EUR: the same totals whatever object carries the step (fallback or the organization descriptor)', () => {
    const fromOrganization = { ...EUR_FALLBACK };
    expect(totals(fromOrganization)).toEqual(totals(EUR_FALLBACK));
    expect(totals({ roundingStep: 0.01 })).toEqual(totals(EUR_FALLBACK));
    // wie bisher: Rabatt bis zum Warenwert, nichts zu zahlen
    expect(totals(EUR_FALLBACK)).toMatchObject({ discount: 4.34, payable: 0 });
  });

  test('CHF: discount capped on the step, amount exact (only cash is rounded, at the till)', () => {
    expect(totals(CHF)).toMatchObject({ discount: 4.3, payable: 0.04 });
    expect(totals({ roundingStep: 0.05 })).toEqual(totals(CHF));
  });
});
