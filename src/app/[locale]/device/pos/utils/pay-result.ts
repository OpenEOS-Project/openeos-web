import type { PaymentMethod } from '@/types/payment';
import type { PaymentsBatchData } from '@/types/table';
import { uuidV4 } from '@/utils/uuid';
import type { PayResult } from '../components/pay-sheet';

/**
 * Zahlart der API zum Ergebnis des Kassieren-Blatts (Geld-Anteil).
 * `free` gibt es dort nicht (keine Zahlung); hier als Bar gezählt wie bisher.
 */
export function paymentMethodOf(result: Pick<PayResult, 'method'>): PaymentMethod {
  switch (result.method) {
    case 'tokens':
      return 'tokens';
    case 'sumup':
      return 'sumup_terminal';
    case 'card':
      return 'card';
    case 'test_cash':
      return 'test_cash';
    case 'test_card':
      return 'test_card';
    default:
      return 'cash';
  }
}

/**
 * Kennung einer Belastung (`requestId` der Sammelzahlung): eine neue je
 * Kassierung; nur die Wiederholung derselben Belastung sendet dieselbe.
 * `uuidV4` statt `crypto.randomUUID`: Kassen im LAN laufen auch über http.
 */
export function newChargeRequestId(): string {
  return uuidV4();
}

/**
 * Felder einer Sammelzahlung aus dem Ergebnis des Kassieren-Blatts:
 * Zahlart des Geldes, erhaltenes Bargeld, Trinkgeld, SumUp-Transaktion,
 * die Wertmarken sowie `requestId` und `expectedTotal` (beide stehen am
 * Ergebnis, damit „Erneut speichern“ sie unverändert wiederholt). Nur mit
 * Marken bezahlt → Zahlart `tokens`.
 *
 * `requestId` und `expectedTotal` nur, wenn die API `payment-quote` meldet
 * (`serverQuote`, ohne Angabe: nein): eine ältere API lehnt unbekannte
 * Felder mit 400 ab.
 */
export function batchPaymentFields(
  result: PayResult,
  { serverQuote }: { serverQuote: boolean } = { serverQuote: false },
): Pick<
  PaymentsBatchData,
  | 'paymentMethod'
  | 'amountReceived'
  | 'tipAmount'
  | 'providerTransactionId'
  | 'tokens'
  | 'tokenExcessAsTip'
  | 'requestId'
  | 'expectedTotal'
> {
  const method = paymentMethodOf(result);
  return {
    paymentMethod: method,
    ...(serverQuote && result.requestId ? { requestId: result.requestId } : {}),
    ...(serverQuote && result.expectedTotal !== undefined ? { expectedTotal: result.expectedTotal } : {}),
    ...(method === 'cash' && result.amountReceived !== undefined ? { amountReceived: result.amountReceived } : {}),
    ...(result.tip > 0 ? { tipAmount: result.tip } : {}),
    ...(result.method === 'sumup' && result.transactionId ? { providerTransactionId: result.transactionId } : {}),
    ...(result.tokens && result.tokens.length > 0 ? { tokens: result.tokens } : {}),
    ...(result.tokenExcessAsTip ? { tokenExcessAsTip: true } : {}),
  };
}

/**
 * Rückgeld (Bargeld und „Bar (Test)“ — dort nur angezeigt, nie gebucht):
 * erhalten − (Betrag − Marken).
 */
export function cashChangeOf(result: PayResult, due: number): number {
  if (result.amountReceived === undefined) return 0;
  return Math.round((result.amountReceived - Math.max(0, due - (result.tokenValue ?? 0))) * 100) / 100;
}
