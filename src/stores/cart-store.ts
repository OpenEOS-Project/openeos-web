'use client';

import { useState, useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Product } from '@/types/product';
import type { SelectedOption } from '@/types/order';
import type { PosTableContext } from '@/types/table';

export interface CartItemPfandType {
  id: string;
  name: string;
  amount: number;
  /** Steuersatz der Pfandart (Standard 19); fehlt in alten Warenkörben. */
  vatRate?: number;
}

export interface CartItem {
  id: string; // Unique cart item ID
  product: Product;
  quantity: number;
  notes: string;
  kitchenNotes: string;
  selectedOptions: SelectedOption[];
  unitPrice: number; // Base price + options price
  pfandType: CartItemPfandType | null; // Deposit snapshot from the product
  // "Nachfüllen": how many of this line's units are refills (guest brought their
  // own container) and therefore carry NO deposit. 0 = all units get a deposit,
  // quantity = whole line is a refill. Always clamped to 0..quantity.
  refillCount: number;
}

/** A deposit return that is being offset ("verrechnet") against the current
 *  sale instead of paid out in cash. Snapshotted from a PfandType. */
export interface CartPfandReturnLine {
  pfandTypeId: string;
  name: string;
  unitAmount: number;
  quantity: number;
  /** Steuersatz der Pfandart (Standard 19); fehlt in alten Warenkörben. */
  vatRate?: number;
}

/** Steuersatz eines Pfand-Snapshots; ohne Angabe der Standard 19 %. */
export const pfandRate = (rate: number | undefined | null) => (rate === undefined || rate === null ? 19 : Number(rate));

export interface AppliedVoucher {
  uid: string; // Unique per application instance (a voucher may be applied multiple times)
  id: string; // DiscountVoucher id
  name: string;
  amount: number; // Resolved discount in EUR (fixed value, or amount entered for manual vouchers)
  allowMultiple?: boolean; // Whether this voucher may be applied more than once per order
}

/** Was zu einem Warenkorb gehört (ohne Veranstaltung/Tisch). */
export interface CartContents {
  items: CartItem[];
  appliedVouchers: AppliedVoucher[];
  pfandReturns: CartPfandReturnLine[];
}

/**
 * Geparkter Warenkorb eines Tisches (bzw. Theke/To-go): noch nicht
 * gesendete Positionen bleiben auf diesem Gerät (Spezifikation §2.6, F4).
 */
export interface ParkedCart extends CartContents {
  context: PosTableContext;
  updatedAt: number;
}

/** Schlüssel eines Parkplatzes: `eventId:table:A03`, `eventId:counter`, `eventId:togo`. */
export function parkKey(eventId: string, context: PosTableContext): string {
  return `${eventId}:${context.kind === 'table' ? `table:${context.key}` : context.kind}`;
}

/** Summe der Positionen (ohne Pfand und Rabatt). */
export function cartItemsTotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
}

/** Pfand auf neue (nicht nachgefüllte) Einheiten, vor Verrechnung. */
export function cartPfandTotal(items: CartItem[]): number {
  return items.reduce((sum, item) => {
    if (!item.pfandType) return sum;
    return sum + item.pfandType.amount * Math.max(item.quantity - item.refillCount, 0);
  }, 0);
}

/**
 * Verrechnung zurückgegebenen Pfands gegen neue Pfand-Einheiten: ganze
 * Einheiten werden zu „Nachfüllen“. Liefert den gutgeschriebenen Betrag und
 * je Position die umgewandelten Einheiten — beim Kassieren wird dieselbe
 * Umwandlung wiederholt, damit Anzeige und Bestellsumme centgenau gleich sind.
 *
 * Verrechnet wird nur innerhalb desselben Steuersatzes: Pfand gehört zum
 * Entgelt, eine Rückgabe zu 19 % darf kein Pfand zu 7 % ersetzen (sonst
 * stimmte die Umsatzsteuer nicht). Was nicht verrechnet wird, zahlt die
 * Kasse wie bisher über „Auszahlen“ aus.
 */
export function cartPfandOffset(
  items: CartItem[],
  pfandReturns: CartPfandReturnLine[],
): { convertedSum: number; byItem: Record<string, number> } {
  const byItem: Record<string, number> = {};
  const remaining = new Map<number, number>();
  for (const l of pfandReturns) {
    const rate = pfandRate(l.vatRate);
    remaining.set(rate, (remaining.get(rate) ?? 0) + l.unitAmount * l.quantity);
  }
  let convertedSum = 0;
  if (![...remaining.values()].some((v) => v > 0)) return { convertedSum, byItem };
  for (const item of items) {
    if (!item.pfandType) continue;
    const amount = item.pfandType.amount;
    const rate = pfandRate(item.pfandType.vatRate);
    let rest = remaining.get(rate) ?? 0;
    let units = Math.max(item.quantity - item.refillCount, 0);
    while (units > 0 && rest >= amount - 1e-9) {
      rest -= amount;
      convertedSum += amount;
      byItem[item.id] = (byItem[item.id] || 0) + 1;
      units--;
    }
    remaining.set(rate, rest);
  }
  return { convertedSum, byItem };
}

/** Zu zahlen für einen Warenkorb: Positionen − Rabatt (≥ 0) + Netto-Pfand. */
export function cartPayable(cart: CartContents, chargePfand: boolean): number {
  const total = cartItemsTotal(cart.items);
  const requested = cart.appliedVouchers.reduce((sum, v) => sum + v.amount, 0);
  const net = Math.max(total - requested, 0);
  if (!chargePfand) return net;
  const pfand = Math.max(
    cartPfandTotal(cart.items) - cartPfandOffset(cart.items, cart.pfandReturns).convertedSum,
    0,
  );
  return net + pfand;
}

export function cartItemCount(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

interface CartState {
  items: CartItem[];
  eventId: string | null;
  tableNumber: string;
  customerName: string;
  notes: string;
  appliedVouchers: AppliedVoucher[];
  // Deposit returns offset against this sale (entered via the Pfand-Rückgabe
  // modal → "Verrechnen"). Reduce the net deposit charged + the token count.
  pfandReturns: CartPfandReturnLine[];
  /** Geparkte Warenkörbe je `parkKey` (nur Tisch-Geräte). */
  parked: Record<string, ParkedCart>;
}

interface CartActions {
  addItem: (
    product: Product,
    quantity?: number,
    selectedOptions?: SelectedOption[],
    kitchenNotes?: string,
  ) => void;
  /** Bearbeitet eine Zeile (Optionen-Blatt): Optionen, Küchennotiz, Menge, Nachfüllen. */
  updateItem: (
    cartItemId: string,
    changes: {
      selectedOptions?: SelectedOption[];
      kitchenNotes?: string;
      quantity?: number;
      refillCount?: number;
    },
  ) => void;
  updateItemQuantity: (cartItemId: string, quantity: number) => void;
  updateItemNotes: (cartItemId: string, notes: string, kitchenNotes?: string) => void;
  setItemRefillCount: (cartItemId: string, refillCount: number) => void;
  removeItem: (cartItemId: string) => void;
  clearCart: () => void;
  /**
   * Kontextwechsel: Der Warenkorb von `from` wird geparkt (leer = Parkplatz
   * frei), der von `to` geladen. `carry` nimmt die ungesendeten Positionen
   * mit zu `to` („Warenkorb mitnehmen“). `to = null` = Startansicht.
   */
  switchContext: (
    eventId: string | null,
    from: PosTableContext | null,
    to: PosTableContext | null,
    carry?: boolean,
  ) => void;
  setEventId: (eventId: string | null) => void;
  setTableNumber: (tableNumber: string) => void;
  setCustomerName: (customerName: string) => void;
  setNotes: (notes: string) => void;
  applyVoucher: (voucher: Omit<AppliedVoucher, 'uid'>) => void;
  removeVoucher: (voucherUid: string) => void;
  clearVouchers: () => void;
  setPfandReturns: (lines: CartPfandReturnLine[]) => void;
  clearPfandReturns: () => void;
  getTotal: () => number;
  getDiscount: () => number;
  getNetTotal: () => number;
  /** Gross deposit on new (non-refill) units in the cart, before offsetting. */
  getPfandTotal: () => number;
  /** Count of new deposit tokens before offsetting (Σ quantity − refillCount). */
  getNewPfandUnits: () => number;
  /** Deposit value being offset against this sale (Σ verrechnete Rückgabe). */
  getReturnedPfandTotal: () => number;
  /** Count of returned tokens being offset. */
  getReturnedPfandUnits: () => number;
  /** Which new deposit units get offset by returns, per cart item, + the
   *  value credited. Replayed at checkout so payable == backend order total. */
  getPfandOffset: () => { convertedSum: number; byItem: Record<string, number> };
  /** Net deposit charged = max(gross − offset, 0). */
  getNetPfandTotal: () => number;
  /** Net tokens to hand out = new − returned (negative ⇒ take tokens back). */
  getNetPfandUnits: () => number;
  getPayableTotal: () => number;
  getItemCount: () => number;
}

const generateCartItemId = () => `cart-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

const calculateUnitPrice = (product: Product, selectedOptions: SelectedOption[]): number => {
  const optionsPrice = selectedOptions
    .filter((opt) => !opt.excluded)
    .reduce((sum, opt) => sum + opt.priceModifier, 0);
  return Number(product.price) + optionsPrice;
};

export const useCartStore = create<CartState & CartActions>()(
  persist(
    (set, get) => ({
      // State
      items: [],
      eventId: null,
      tableNumber: '',
      customerName: '',
      notes: '',
      appliedVouchers: [],
      pfandReturns: [],
      parked: {},

      // Actions
      addItem: (product, quantity = 1, selectedOptions = [], kitchenNotes = '') => {
        const state = get();

        // Gleiche Kombination (Produkt + Optionen + Küchennotiz) erhöht die Menge
        const existingItem = state.items.find(
          (item) =>
            item.product.id === product.id &&
            JSON.stringify(item.selectedOptions) === JSON.stringify(selectedOptions) &&
            (item.kitchenNotes || '') === kitchenNotes
        );

        if (existingItem) {
          // Increment quantity
          set({
            items: state.items.map((item) =>
              item.id === existingItem.id
                ? { ...item, quantity: item.quantity + quantity }
                : item
            ),
          });
        } else {
          // Add new item — snapshot the product's deposit type (if any)
          const pfandType: CartItemPfandType | null = product.pfandType
            ? {
                id: product.pfandType.id,
                name: product.pfandType.name,
                amount: Number(product.pfandType.amount),
                vatRate: pfandRate(product.pfandType.vatRate),
              }
            : null;
          const newItem: CartItem = {
            id: generateCartItemId(),
            product,
            quantity,
            notes: '',
            kitchenNotes,
            selectedOptions,
            unitPrice: calculateUnitPrice(product, selectedOptions),
            pfandType,
            refillCount: 0,
          };
          set({ items: [...state.items, newItem] });
        }
      },

      updateItem: (cartItemId, changes) => {
        set({
          items: get().items.map((item) => {
            if (item.id !== cartItemId) return item;
            const selectedOptions = changes.selectedOptions ?? item.selectedOptions;
            const quantity = Math.max(1, changes.quantity ?? item.quantity);
            const refillCount = Math.max(
              0,
              Math.min(changes.refillCount ?? item.refillCount, quantity),
            );
            return {
              ...item,
              selectedOptions,
              kitchenNotes: changes.kitchenNotes ?? item.kitchenNotes,
              quantity,
              refillCount,
              unitPrice: calculateUnitPrice(item.product, selectedOptions),
            };
          }),
        });
      },

      setItemRefillCount: (cartItemId, refillCount) => {
        set({
          items: get().items.map((item) =>
            item.id === cartItemId
              ? { ...item, refillCount: Math.max(0, Math.min(refillCount, item.quantity)) }
              : item
          ),
        });
      },

      updateItemQuantity: (cartItemId, quantity) => {
        if (quantity <= 0) {
          get().removeItem(cartItemId);
          return;
        }
        set({
          items: get().items.map((item) =>
            item.id === cartItemId
              ? { ...item, quantity, refillCount: Math.min(item.refillCount, quantity) }
              : item
          ),
        });
      },

      updateItemNotes: (cartItemId, notes, kitchenNotes) => {
        set({
          items: get().items.map((item) =>
            item.id === cartItemId
              ? { ...item, notes, ...(kitchenNotes !== undefined && { kitchenNotes }) }
              : item
          ),
        });
      },

      removeItem: (cartItemId) => {
        set({ items: get().items.filter((item) => item.id !== cartItemId) });
      },

      clearCart: () => {
        set({
          items: [],
          tableNumber: '',
          customerName: '',
          notes: '',
          appliedVouchers: [],
          pfandReturns: [],
        });
      },

      switchContext: (eventId, from, to, carry = false) => {
        const state = get();
        const current: CartContents = {
          items: state.items,
          appliedVouchers: state.appliedVouchers,
          pfandReturns: state.pfandReturns,
        };
        if (!eventId) {
          if (!carry) set({ items: [], appliedVouchers: [], pfandReturns: [] });
          return;
        }
        const fromKey = from ? parkKey(eventId, from) : null;
        const toKey = to ? parkKey(eventId, to) : null;
        if (fromKey && fromKey === toKey) return;

        const parked = { ...state.parked };
        if (fromKey) {
          if (!carry && current.items.length > 0) {
            parked[fromKey] = { ...current, context: from!, updatedAt: Date.now() };
          } else {
            delete parked[fromKey];
          }
        }
        const target = toKey ? parked[toKey] : undefined;
        if (toKey) delete parked[toKey];

        const next: CartContents = carry
          ? {
              items: [...(target?.items ?? []), ...current.items],
              appliedVouchers: [...(target?.appliedVouchers ?? []), ...current.appliedVouchers],
              pfandReturns: current.pfandReturns.length ? current.pfandReturns : (target?.pfandReturns ?? []),
            }
          : {
              items: target?.items ?? [],
              appliedVouchers: target?.appliedVouchers ?? [],
              pfandReturns: target?.pfandReturns ?? [],
            };
        set({ parked, ...next });
      },

      setEventId: (eventId) => {
        // Clear cart when event changes; parked carts of other events go too.
        const currentEventId = get().eventId;
        if (currentEventId !== eventId) {
          const parked = Object.fromEntries(
            Object.entries(get().parked).filter(([key]) => !!eventId && key.startsWith(`${eventId}:`)),
          );
          set({ eventId, items: [], appliedVouchers: [], pfandReturns: [], parked });
        } else {
          set({ eventId });
        }
      },

      setTableNumber: (tableNumber) => set({ tableNumber }),
      setCustomerName: (customerName) => set({ customerName }),
      setNotes: (notes) => set({ notes }),

      applyVoucher: (voucher) => {
        const existing = get().appliedVouchers;
        // Single-use vouchers may only be applied once; multi-use ones can
        // stack as separate instances (each with its own uid).
        if (!voucher.allowMultiple && existing.some((v) => v.id === voucher.id)) return;
        const uid = `voucher-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        set({ appliedVouchers: [...existing, { ...voucher, uid }] });
      },

      removeVoucher: (voucherUid) => {
        set({ appliedVouchers: get().appliedVouchers.filter((v) => v.uid !== voucherUid) });
      },

      clearVouchers: () => set({ appliedVouchers: [] }),

      setPfandReturns: (lines) =>
        set({ pfandReturns: lines.filter((l) => l.quantity > 0) }),

      clearPfandReturns: () => set({ pfandReturns: [] }),

      getTotal: () => cartItemsTotal(get().items),

      getDiscount: () => {
        const total = get().items.reduce(
          (sum, item) => sum + item.unitPrice * item.quantity,
          0
        );
        const requested = get().appliedVouchers.reduce((sum, v) => sum + v.amount, 0);
        // Cap the discount at the cart total — the difference is never paid out.
        return Math.min(requested, total);
      },

      getNetTotal: () => {
        const total = get().items.reduce(
          (sum, item) => sum + item.unitPrice * item.quantity,
          0
        );
        const requested = get().appliedVouchers.reduce((sum, v) => sum + v.amount, 0);
        return Math.max(total - requested, 0);
      },

      // Deposit on new units only — refilled units (guest's own container)
      // carry no deposit. depositUnits = quantity − refillCount.
      getPfandTotal: () => cartPfandTotal(get().items),

      getNewPfandUnits: () => {
        return get().items.reduce((sum, item) => {
          if (!item.pfandType) return sum;
          return sum + Math.max(item.quantity - item.refillCount, 0);
        }, 0);
      },

      getReturnedPfandTotal: () => {
        return get().pfandReturns.reduce((sum, l) => sum + l.unitAmount * l.quantity, 0);
      },

      getReturnedPfandUnits: () => {
        return get().pfandReturns.reduce((sum, l) => sum + l.quantity, 0);
      },

      // Offset returned deposit against the cart's NEW deposit units (see
      // cartPfandOffset) — replayed at checkout so payable == order total.
      getPfandOffset: () => cartPfandOffset(get().items, get().pfandReturns),

      getNetPfandTotal: () => {
        return Math.max(get().getPfandTotal() - get().getPfandOffset().convertedSum, 0);
      },

      getNetPfandUnits: () => {
        return get().getNewPfandUnits() - get().getReturnedPfandUnits();
      },

      // Products minus discount (floored at 0), plus the NET deposit after
      // offsetting any returned deposit ("verrechnet") against new deposits.
      getPayableTotal: () => cartPayable(get(), true),

      getItemCount: () => cartItemCount(get().items),
    }),
    {
      name: 'openeos-cart',
      version: 2,
      // v0 carts had a boolean `isRefill` per item and no `pfandReturns`.
      // Map the boolean onto the new per-unit `refillCount` (true ⇒ whole line).
      // v2 adds the parked carts per table.
      migrate: (persisted: unknown, version: number) => {
        const state = (persisted ?? {}) as Record<string, unknown>;
        if (version < 1) {
          const items = (state.items as Array<Record<string, unknown>>) ?? [];
          state.items = items.map((item) => ({
            ...item,
            refillCount:
              (item.refillCount as number | undefined) ??
              (item.isRefill ? (item.quantity as number) : 0),
          }));
          state.pfandReturns = (state.pfandReturns as unknown[]) ?? [];
        }
        if (version < 2) {
          state.parked = (state.parked as Record<string, unknown>) ?? {};
        }
        return state as unknown as CartState;
      },
      partialize: (state) => ({
        items: state.items,
        eventId: state.eventId,
        tableNumber: state.tableNumber,
        customerName: state.customerName,
        notes: state.notes,
        appliedVouchers: state.appliedVouchers,
        pfandReturns: state.pfandReturns,
        parked: state.parked,
      }),
    }
  )
);

// Hydration helpers
export const waitForCartHydration = () => {
  return new Promise<void>((resolve) => {
    if (useCartStore.persist.hasHydrated()) {
      resolve();
    } else {
      const unsubscribe = useCartStore.persist.onFinishHydration(() => {
        unsubscribe();
        resolve();
      });
    }
  });
};

export const useCartHydration = () => {
  const [hasHydrated, setHasHydrated] = useState(useCartStore.persist.hasHydrated());

  useEffect(() => {
    const unsubscribe = useCartStore.persist.onFinishHydration(() => {
      setHasHydrated(true);
    });

    // Check again in case it hydrated between render and effect
    if (useCartStore.persist.hasHydrated()) {
      setHasHydrated(true);
    }

    return unsubscribe;
  }, []);

  return hasHydrated;
};
