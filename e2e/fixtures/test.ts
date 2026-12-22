import { type Page, type Route, test as base, expect } from '@playwright/test';

/**
 * Grundlage aller Specs: `test` und `expect` von Playwright, dazu das
 * Aufraeumen der Antwort-Attrappen (page.route / context.route).
 *
 * Viele Tests veraendern echte Antworten (route.fetch → route.fulfill).
 * Laeuft am Testende noch eine solche Anfrage — etwa das Neuladen einer
 * Liste nach dem letzten Klick —, schliesst Playwright den Kontext mitten
 * im Handler, und der Test schlug mit „Response has been disposed“ oder
 * „Target page, context or browser has been closed“ fehl, obwohl alles
 * Gepruefte stimmte. Deshalb werden alle Handler vor dem Schliessen
 * entfernt; Fehler aus Handlern, die dann noch laufen, zaehlen nicht mehr.
 * Fehler waehrend des Tests bleiben Fehler.
 */
/**
 * Die Ersteinrichtung fragt kein Land ab — die Testorganisation hat keins
 * und verhält sich in der API deshalb wie bisher (Bargeld, Wertmarken,
 * 19 %). Admins einer Organisation ohne Land fragt die Oberfläche aber
 * beim Anmelden mit einem Dialog danach, der alles andere sperrt. Damit die
 * Suite auf ihren festen Daten bleibt, sieht die Oberfläche hier
 * „Deutschland“ (wie sie eine Organisation ohne Land ohnehin behandelt);
 * die API bleibt unverändert. Specs, die das Land selbst vortäuschen
 * (page.route), gehen vor — siehe country-required-dialog.spec.ts.
 * Eigene page.route-Handler mit route.fetch (z. B. für /auth/login oder
 * /auth/me) umgehen diese Route, weil route.fetch direkt ins Netz geht; sie
 * rufen deshalb `fillUiCountry` auf ihren Antwortdaten auf.
 */
const UI_COUNTRY = 'DE';

type Json = Record<string, unknown>;

/**
 * Organisation ohne Land (`country: null` neben `slug`) und den Stand der
 * Betriebsart (`country: null` neben `cashAllowed`) auf „DE“ setzen, auch
 * verschachtelt.
 */
function fillCountry(value: unknown, depth = 0): void {
  if (!value || typeof value !== 'object' || depth > 5) return;
  if (Array.isArray(value)) {
    for (const item of value) fillCountry(item, depth + 1);
    return;
  }
  const obj = value as Json;
  if ('country' in obj && obj.country == null && ('slug' in obj || 'cashAllowed' in obj))
    obj.country = UI_COUNTRY;
  for (const child of Object.values(obj)) fillCountry(child, depth + 1);
}

async function withUiCountry(route: Route): Promise<void> {
  const method = route.request().method();
  if (method === 'OPTIONS') return route.fallback();
  // Node schliesst ungenutzte Verbindungen nach 5 s. Trifft die Abfrage genau
  // diesen Moment, meldet route.fetch „socket hang up“ — ein Browser baut dann
  // von sich aus eine neue Verbindung auf. Nur fuer Abfragen und nur bei
  // Verbindungsabbruch; Fehlerantworten der API bleiben Fehler.
  const response = await route.fetch({ maxRetries: method === 'GET' ? 2 : 0 });
  const isJson = (response.headers()['content-type'] ?? '').includes('application/json');
  const json = isJson
    ? ((await response.json().catch(() => null)) as { data?: unknown } | null)
    : null;
  if (!json?.data) return route.fulfill({ response });
  fillCountry(json.data);
  await route.fulfill({ response, json });
}

/** Land in einer Antwort ergänzen — für eigene page.route-Handler (siehe oben). */
export function fillUiCountry(data: unknown): void {
  fillCountry(data);
}

/**
 * Betriebsart der Veranstaltungen aus den Antworten nehmen: die Oberfläche
 * nimmt dann die der Organisation. Für Specs, die eine Betriebsart nur an
 * der Organisation vortäuschen — die Veranstaltungen der Testdatenbank
 * haben ihre eigene.
 */
export async function eventsFollowOrganization(page: Page): Promise<void> {
  await page.route(/\/api\/organizations\/[0-9a-f-]{36}\/events(\/active)?(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const json = (await response.json().catch(() => null)) as { data?: Json | Json[] | null } | null;
    if (!json) return route.fulfill({ response });
    for (const event of [json.data ?? []].flat()) {
      delete event.operatingMode;
      delete event.operatingModeView;
    }
    await route.fulfill({ response, json });
  });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    // Alles, was eine Organisation zurückgibt: Anmeldung, /auth/me, Listen
    // und Antworten auf Änderungen (die Oberfläche übernimmt sie in den Store).
    await context.route(/\/api\/(auth\/|organizations(\/|\?|$))/, withUiCountry);
    await use(context);
    // Eine Seite, die gerade zugeht, hat ohnehin keine Handler mehr.
    for (const page of context.pages()) {
      await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    }
    await context.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
  },
});

export { expect };
