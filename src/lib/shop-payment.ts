import type { OrganizationSettings } from '@/types/organization';
import { getOperatingMode, type OperatingModeOrg } from '@/lib/operating-mode';

/**
 * Kann der Shop (auch über Tisch-QR-Codes) online bezahlen lassen?
 *
 * Bezahlt wird dort nur mit SumUp Online — dieselbe Bedingung wie in der
 * API (`onlinePaymentAvailable` im öffentlichen Shop): SumUp eingeschaltet
 * und mit API-Schlüssel und Händlernummer eingerichtet. Ohne nimmt der Shop
 * keine echten Bestellungen an (Testbestellungen im Testmodus gehen).
 */
export function isShopOnlinePaymentReady(settings: Partial<OrganizationSettings> | null | undefined): boolean {
  if (settings?.integrations?.sumup?.enabled !== true) return false;
  return !!settings.sumup?.apiKey?.trim() && !!settings.sumup?.merchantCode?.trim();
}

/**
 * Warnung „Ohne SumUp keine Online-Bestellungen“ zeigen? Nicht in „Nur
 * Bons“ (Betriebsart der Veranstaltung): dort gibt es online ohnehin nichts zu bestellen, der Shop sagt
 * „Bestellungen nur vor Ort“.
 */
export function shouldWarnShopPayment(
  org: (OperatingModeOrg & { settings?: Partial<OrganizationSettings> | null }) | null | undefined,
): boolean {
  if (!org) return false;
  if (getOperatingMode(org) === 'orders_only') return false;
  return !isShopOnlinePaymentReady(org.settings);
}
