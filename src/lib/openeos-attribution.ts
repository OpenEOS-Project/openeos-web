/**
 * Kleiner Hinweis auf OpenEOS unten auf Bon, digitalem Beleg, Tischkarte und
 * Kundenanzeige. Nur der gedruckte Bon lässt sich abschalten
 * (`settings.receipt.printAttribution`), weil er dem Verein gehört.
 */

/** Text auf gedruckten Bons, wie ihn die API schickt (nur ASCII). */
export const PRINT_ATTRIBUTION_TEXT = 'Kasse: OpenEOS - openeos.de';

/** Ziel des Hinweises, mit Herkunft für die Auswertung. */
export function attributionUrl(source: string): string {
  return `https://openeos.de/?utm_source=${encodeURIComponent(source)}`;
}

/** Druckt die Organisation den Hinweis auf Bons? Standard ja. */
export function printsAttribution(
  settings: { receipt?: { printAttribution?: boolean } } | null | undefined,
): boolean {
  return settings?.receipt?.printAttribution !== false;
}
