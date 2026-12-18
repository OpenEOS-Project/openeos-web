import type { Category } from './category';
import type { Product } from './product';

// Enums
export type OrderStatus = 'open' | 'in_progress' | 'ready' | 'completed' | 'cancelled';
export type OrderPaymentStatus = 'unpaid' | 'partly_paid' | 'paid' | 'refunded';
export type OrderSource = 'pos' | 'online' | 'qr_order';
export type OrderFulfillmentType = 'table_service' | 'counter_pickup';
export type OrderPriority = 'normal' | 'high' | 'rush';
export type OrderItemStatus = 'pending' | 'preparing' | 'ready' | 'delivered' | 'cancelled';

// Selected Option for Order Items
export interface SelectedOption {
  group: string;
  option: string;
  priceModifier: number;
  excluded?: boolean;
}

export interface OrderItemOptions {
  selected: SelectedOption[];
}

// Order Item
export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  categoryId: string;
  productName: string;
  categoryName: string;
  quantity: number;
  unitPrice: number;
  optionsPrice: number;
  taxRate: number;
  totalPrice: number;
  options: OrderItemOptions;
  status: OrderItemStatus;
  notes: string | null;
  kitchenNotes: string | null;
  paidQuantity: number;
  refundedQuantity?: number;
  pfandTypeId: string | null;
  depositAmount: number;
  isRefill: boolean;
  /** Produktionsstandort (Station); null = ohne Station, direkt ausgegeben. */
  productionStationId?: string | null;
  preparedAt: string | null;
  readyAt: string | null;
  deliveredAt: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  product?: Product;
  category?: Category;
}

/** Metadaten der Bestellung (Prüfhinweis bei abweichend belasteter Karte). */
export interface OrderMetadata {
  /** Zahlung gebucht, aber Betrag weicht ab: wartet auf Prüfung. */
  reviewRequired?: boolean;
  /** Abweichung: erwartet, fällig, belastet (+ Sammelzahlung). */
  /** Abweichung einer belasteten Karte; `excess` = Mehrbetrag, nicht gebucht (Prüfung entscheidet). */
  totalMismatch?: { expected?: number; due?: number; charged?: number; excess?: number; batchId?: string };
  reviewResolvedAt?: string;
  reviewResolvedBy?: string;
  reviewNote?: string;
  [key: string]: unknown;
}

// Order
export interface Order {
  id: string;
  /**
   * Nur in der Antwort von POST /device-api/orders: TSE-Vorgänge der
   * Anlage (Bestellvorgang bzw. Kassenbelege der Zahlungen). Leer ohne
   * aktive Cloud-TSE.
   */
  tseTransactions?: import('@/types/tse').TseReceiptView[];
  /**
   * Nur in der Antwort von POST /device-api/orders mit `payment`: `true`, wenn
   * die Zahlung schon gebucht war (Wiederholung) und nichts neu gebucht wurde.
   */
  paymentReplayed?: boolean;
  organizationId: string;
  eventId: string | null;
  orderNumber: string;
  dailyNumber: number;
  tableNumber: string | null;
  customerName: string | null;
  customerPhone: string | null;
  status: OrderStatus;
  paymentStatus: OrderPaymentStatus;
  source: OrderSource;
  fulfillmentType: OrderFulfillmentType;
  subtotal: number;
  taxTotal: number;
  total: number;
  paidAmount: number;
  /** Rundung auf den Währungsschritt (CHF 0.05); fehlt = 0. */
  roundingAmount?: number;
  tipAmount: number;
  discountAmount: number;
  discountReason: string | null;
  pfandTotal: number;
  metadata?: OrderMetadata | null;
  /** Im Testmodus der Veranstaltung entstanden (kein echter Umsatz). */
  isTest?: boolean;
  notes: string | null;
  priority: OrderPriority;
  estimatedReadyAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  /** Früher „Ohne Zahlung abgeschlossen“ (nur noch Historie, entsteht nicht mehr). */
  closedWithoutPaymentAt?: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdByDeviceId: string | null;
  onlineSessionId: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
  /** Member who rang up the order (POS/manual). Only the display fields are returned. */
  createdByUser?: { id: string; firstName: string; lastName: string } | null;
  /** Device/terminal that created the order. */
  createdByDevice?: { id: string; name: string } | null;
  /** Bedienung: verantwortlich (Tisch), sonst die aufnehmende. */
  waiter?: { id: string; name: string; shortName: string | null; color: string | null } | null;
  /** Summe der Erstattungen (Gegenbelege). */
  refundedAmount?: number;
  /** Ein Status je Bestellung, gleich in Kasse und Verwaltung. */
  displayStatus?: import('./order-history').OrderDisplayStatus;
}

export type OrderChannel = 'service' | 'counter' | 'online' | 'qr';

/** Derive a human-facing ordering channel from an order's source + fulfillment. */
export function getOrderChannel(order: Pick<Order, 'source' | 'fulfillmentType'>): OrderChannel {
  // Table QR code (shop with a fixed table) has its own channel.
  if (order.source === 'qr_order') return 'qr';
  if (order.source === 'online') return 'online';
  return order.fulfillmentType === 'table_service' ? 'service' : 'counter';
}

// DTOs for creating/updating orders
export interface CreateOrderItemData {
  productId: string;
  quantity: number;
  notes?: string;
  kitchenNotes?: string;
  selectedOptions?: SelectedOption[];
  isRefill?: boolean;
}

export interface CreateOrderData {
  eventId?: string;
  tableNumber?: string;
  /** Vordefinierter Tisch (Tischbetrieb `predefined`; bei `free` best effort). */
  tableId?: string;
  /** Idempotenz: eine Wiederholung mit derselben ID liefert die bestehende Bestellung. */
  clientRequestId?: string;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  priority?: OrderPriority;
  source?: OrderSource;
  fulfillmentType?: OrderFulfillmentType;
  items?: CreateOrderItemData[];
  discountAmount?: number;
  discountReason?: string;
  /**
   * Nur Geräte-API: Zahlung gleich mitbuchen (eine Transaktion, alles oder
   * nichts). Pflicht im Kassiermodus `immediate`; `orderIds` = weitere
   * offene Bestellungen, die mitbezahlt werden (die neue kommt als letzte).
   */
  payment?: Omit<import('./table').PaymentsBatchData, 'orderIds' | 'requestId'> & { orderIds?: string[] };
}

export interface UpdateOrderData {
  tableNumber?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  notes?: string | null;
  priority?: OrderPriority;
  discountAmount?: number;
  discountReason?: string | null;
}

export interface AddOrderItemData {
  productId: string;
  quantity: number;
  notes?: string;
  kitchenNotes?: string;
  selectedOptions?: SelectedOption[];
}

export interface UpdateOrderItemData {
  quantity?: number;
  notes?: string | null;
  kitchenNotes?: string | null;
}

export interface CancelOrderData {
  reason?: string;
}

export interface QueryOrdersParams {
  eventId?: string;
  status?: OrderStatus;
  paymentStatus?: OrderPaymentStatus;
  source?: OrderSource;
  fulfillmentType?: OrderFulfillmentType;
  tableNumber?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Suche: Nummer, Tisch, Name oder Produkt. */
  q?: string;
  /** Status wie in der Kasse, kommagetrennt (z. B. `unpaid,refunded`). */
  displayStatus?: string;
  /** Zahlart, kommagetrennt: cash, card, sumup, discount. */
  paymentMethod?: string;
  /** Nur Testbestellungen (`true`) oder nur echte (`false`). */
  isTest?: boolean;
  /** Nur Bestellungen mit offenem Prüfhinweis (`true`) bzw. ohne (`false`). */
  reviewRequired?: boolean;
  includeItems?: boolean;
  page?: number;
  limit?: number;
}

/** Filter params accepted by GET /organizations/:id/orders/stats (same filters, no paging). */
export type QueryOrderStatsParams = Omit<QueryOrdersParams, 'page' | 'limit' | 'includeItems'>;

/** CSV-Export: `orders` = eine Zeile je Bestellung, `items` = eine Zeile je Position. */
export type OrdersExportVariant = 'orders' | 'items';

/** Params of GET /organizations/:id/orders/export (same filters as the list, no paging). */
export type ExportOrdersParams = QueryOrderStatsParams & { variant: OrdersExportVariant };

/** Aggregates over ALL orders matching the filters (not just the current page). */
export interface OrderStats {
  count: number;
  revenue: number;
  avgReceipt: number;
  pfand: number;
  /** Bestellungen mit offenem Prüfhinweis (zu den Filtern). */
  reviewRequired?: number;
}
