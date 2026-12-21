import type { Organization } from '@/types/organization';

/** Angebot hinter einem Aktionslink (GET /promo/:code). */
export interface PromoOffer {
  partnerName: string;
  percent: number;
  durationMonths: number;
  redeemableUntil: string | null;
  newCustomersOnly: boolean;
  pricePerDay: number;
  discountedPricePerDay: number;
  monthlyCap: number | null;
  discountedMonthlyCap: number | null;
}

export type PromoOrganizationStatus =
  | 'eligible'
  | 'already_redeemed'
  | 'new_customers_only'
  | 'better_discount';

/** Organisation des Benutzers, für die er die Aktion einlösen könnte. */
export interface PromoOrganization {
  id: string;
  name: string;
  status: PromoOrganizationStatus;
}

/** Aktion, wie der Super-Admin sie sieht. */
export interface PromoCampaign {
  id: string;
  name: string;
  partnerName: string;
  code: string;
  percent: number;
  durationMonths: number;
  redeemableUntil: string | null;
  maxRedemptions: number | null;
  isActive: boolean;
  newCustomersOnly: boolean;
  redemptions: number;
  createdAt: string;
}

export type PromoCampaignInput = Omit<PromoCampaign, 'id' | 'redemptions' | 'createdAt' | 'code'> & {
  /** Leer beim Anlegen: der Server erzeugt einen. */
  code?: string;
};

export interface PromoRedemption {
  id: string;
  createdAt: string;
  percent: number;
  validUntil: string;
  status: 'active' | 'expired' | 'revoked';
  revokedAt: string | null;
  organization: { id: string; name: string; deleted: boolean };
  possibleDuplicates: {
    id: string;
    name: string;
    reason: 'tax_number' | 'name_and_place';
    redeemed: boolean;
  }[];
}

/** Parameter, mit dem die Registrierung den Code bekommt. */
export const PROMO_PARAM = 'aktion';

export function promoPath(code: string): string {
  return `/aktion/${encodeURIComponent(code)}`;
}

function todayIn(timeZone: string, now: Date): string {
  // en-CA schreibt Daten als JJJJ-MM-TT.
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
}

export type PromoCampaignState = 'active' | 'inactive' | 'expired' | 'full';

/** Ob die Aktion gerade einlösbar ist, sonst warum nicht. */
export function promoCampaignState(
  campaign: Pick<PromoCampaign, 'isActive' | 'redeemableUntil' | 'maxRedemptions' | 'redemptions'>,
  now: Date = new Date(),
): PromoCampaignState {
  if (!campaign.isActive) return 'inactive';
  if (campaign.redeemableUntil && campaign.redeemableUntil < todayIn('Europe/Berlin', now)) return 'expired';
  if (campaign.maxRedemptions !== null && campaign.redemptions >= campaign.maxRedemptions) return 'full';
  return 'active';
}

/**
 * Laufender Rabatt der Organisation; „gültig bis“ schließt den Tag ein, wie
 * in der Preisberechnung der API.
 */
export function activeDiscountOf(
  organization: Pick<Organization, 'discountPercent' | 'discountValidUntil' | 'settings'> | null | undefined,
  now: Date = new Date(),
): { percent: number; validUntil: string | null } | null {
  const percent = Number(organization?.discountPercent ?? 0);
  if (!organization || !(percent > 0)) return null;
  const validUntil = organization.discountValidUntil?.slice(0, 10) ?? null;
  const timeZone = organization.settings?.timezone || 'Europe/Berlin';
  if (validUntil && validUntil < todayIn(timeZone, now)) return null;
  return { percent, validUntil };
}
