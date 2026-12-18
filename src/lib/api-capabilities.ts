/**
 * Fähigkeiten des API-Stands (`capabilities` an der Organisation: Verwaltung
 * über `/auth/me` bzw. `GET /organizations/:id`, Gerät über
 * `GET /device-api/organization`).
 *
 * Neue Felder und Endpunkte nutzt die Oberfläche erst, wenn die API die
 * passende Fähigkeit meldet. Fehlt die Liste (ältere API, Antwort noch nicht
 * da) oder steht die Fähigkeit nicht darin, verhält sich die Oberfläche wie
 * vorher: keine neuen Felder im Request, keine neuen Endpunkte. So lassen
 * sich API und Oberfläche getrennt ausrollen und zurückrollen.
 *
 * - `currency`: Währungsdeskriptor, Währung beim Landwechsel und
 *   Währungs-Übersteuerung (`PATCH /admin/organizations/:id/currency`).
 * - `tax-rates`: Steuersätze von der API (`GET /organizations/:id/tax-rates`,
 *   auch `?scope=country`) statt der festen Liste (`src/lib/legacy-tax-rates.ts`).
 * - `rounding`: die API rundet Barzahlungen auf den Schritt der Währung
 *   (CHF 0.05) und prüft Bar-Eingaben darauf; Karte und online genau. Ohne sie gilt überall der Schritt 0.01
 *   (`effectiveCurrency`), die Kasse rechnet dann wie vorher.
 * - `payment-quote`: Zahlbetrag offener Bestellungen von der API
 *   (`POST /device-api/orders/quote`), `expectedTotal` und `requestId` bei
 *   Zahlungen, Wiederholung (`replayed`/`paymentReplayed`), Prüfhinweis an
 *   Bestellungen (`?reviewRequired=true`, `review/resolve`). Ohne sie
 *   kassiert die Kasse den lokal gerechneten Betrag und sendet die Zahlung
 *   wie vorher; die Bestellliste zeigt keinen Prüf-Filter. Nur für
 *   Organisationen außerhalb des Euro (`serverQuoteEnabled`): EUR/DE bleibt
 *   genau wie bisher.
 */
export type ApiCapability = 'currency' | 'tax-rates' | 'rounding' | 'payment-quote';

/** Alles, was eine `capabilities`-Liste tragen kann (Organisation, Geräte-Organisation). */
export interface CapabilitySource {
  capabilities?: readonly string[] | null;
}

/** Meldet die API diese Fähigkeit? Ohne Quelle oder ohne Liste: nein. */
export function hasCapability(source: CapabilitySource | null | undefined, capability: ApiCapability): boolean {
  const list = source?.capabilities;
  return Array.isArray(list) && list.includes(capability);
}

/**
 * Server-Abfrage des Zahlbetrags (`payment-quote`) nur für Organisationen
 * außerhalb des Euro (Entscheidung des Betreibers): deutsche/EUR-Kassen
 * bleiben genau wie bisher — keine Abfrage, kein `expectedTotal`, keine
 * `requestId`, kein Prüfhinweis. Die API meldet die Fähigkeit für EUR auch
 * nicht; die Prüfung hier sichert gegen eine API, die es doch tut.
 */
export function serverQuoteEnabled(capable: boolean, currency: { code: string }): boolean {
  return capable && currency.code !== 'EUR';
}
