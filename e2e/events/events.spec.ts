import { test, expect } from '../fixtures/auth.fixture';
import { EventsPage } from '../pages/events.page';
import { todayKey } from '../fixtures/test-data';

/** Eindeutig je Lauf: lokal laeuft die Suite wiederholt gegen dieselbe Datenbank. */
const unique = (prefix: string) => `${prefix} ${Date.now()}`;

test.describe('Events', () => {
  test.describe('Event List', () => {
    test('shows events page with create button', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();
      await expect(eventsPage.createButton).toBeVisible();
    });
  });

  test.describe('Event Creation', () => {
    test('can create a new event', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const eventName = unique('Sommerfest');
      await eventsPage.createEvent({
        name: eventName,
        description: 'E2E Test Event',
        startDate: '2026-03-01',
        endDate: '2026-03-03',
      });

      const row = eventsPage.row(eventName);
      await expect(row).toContainText('E2E Test Event');
      await expect(row).toContainText('01.03.2026 – 03.03.2026');
    });

    test('new event starts inactive', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const eventName = unique('Entwurf');
      await eventsPage.createEvent({ name: eventName, startDate: '2026-03-01' });

      await eventsPage.expectStatus(eventName, 'Inaktiv');
      // Eintaegig: nur ein Datum, kein Bereich.
      await expect(eventsPage.row(eventName)).toContainText('01.03.2026');
      await expect(eventsPage.row(eventName)).not.toContainText('–');
    });

    test('requires a name', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      await eventsPage.createButton.click();
      await eventsPage.modal.getByLabel('Startdatum').fill('2026-03-01');
      await eventsPage.modal.getByRole('button', { name: 'Erstellen' }).click();
      await expect(eventsPage.modal.getByText('Bitte gib einen Namen ein')).toBeVisible();
    });

    // Eigenstaendig kostet eine Veranstaltung nichts; der Preis-Hinweis
    // des gehosteten Betriebs darf im Dialog nicht auftauchen.
    test('shows no price on a self-hosted install', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      await eventsPage.createButton.click();
      await eventsPage.modal.getByLabel('Startdatum').fill('2026-03-01');
      await eventsPage.modal.getByLabel('Enddatum').fill('2026-03-03');
      await expect(eventsPage.modal.getByText('3 Veranstaltungstage')).toBeVisible();
      await expect(eventsPage.modal.getByText(/Freischalten kostet/)).toHaveCount(0);
    });

    // Der Vorlauf ist fest (12 Stunden) — kein Eingabefeld mehr, nur der Hinweis.
    test('shows the fixed sales start instead of a lead time field', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      await eventsPage.createButton.click();
      await expect(eventsPage.modal.getByText('Echter Verkauf beginnt vorher')).toHaveCount(0);
      await expect(eventsPage.modal.getByRole('spinbutton', { name: /Echter Verkauf/ })).toHaveCount(0);
      await expect(eventsPage.modal.getByTestId('event-sales-start-info')).toContainText(
        'Echter Verkauf beginnt am Vorabend um 18:00 Uhr – fest 12 Stunden vor dem ersten Tag',
      );
    });

    // Den Festort (Betriebsstätte für die Mitteilung ans Finanzamt) gibt es
    // schon beim Anlegen, wie beim Bearbeiten.
    test('asks for the venue when creating and keeps it for editing', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const eventName = unique('Seefest');
      await eventsPage.createButton.click();
      const modal = eventsPage.modal;
      await modal.getByRole('textbox', { name: 'Name' }).fill(eventName);
      await modal.getByLabel('Startdatum').fill('2026-03-01');
      const source = modal.getByLabel('Übernehmen aus');
      if (await source.isVisible()) await source.selectOption('');

      const venue = modal.getByTestId('event-venue');
      await expect(venue).toContainText('Findet das Fest an der Vereinsanschrift statt?');
      await expect(modal.getByTestId('event-venue-home')).toBeChecked();
      await modal.getByTestId('event-venue-elsewhere').check();
      const submit = modal.getByRole('button', { name: 'Erstellen' });
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(modal.getByText('Bitte gib Name, Straße, PLZ und Ort des Festorts an.')).toBeVisible();

      await modal.getByTestId('event-venue-name').fill('Festplatz am See');
      await modal.getByTestId('event-venue-street').fill('Seeweg 3');
      await modal.getByTestId('event-venue-zip').fill('12345');
      await modal.getByTestId('event-venue-city').fill('Musterstadt');
      await submit.click();
      await expect(modal).toHaveCount(0);
      await expect(eventsPage.row(eventName)).toBeVisible();

      await eventsPage.rowAction(eventName, 'Bearbeiten');
      await expect(modal.getByTestId('event-venue-elsewhere')).toBeChecked();
      await expect(modal.getByTestId('event-venue-name')).toHaveValue('Festplatz am See');
      await expect(modal.getByTestId('event-venue-city')).toHaveValue('Musterstadt');
    });
  });

  test.describe('Event Activation', () => {
    // Ersetzt "shows insufficient credits modal": Guthaben gibt es nicht
    // mehr (abgerechnet wird je Veranstaltung), und eigenstaendig gar
    // nicht. Dort aktiviert der Knopf sofort, ohne Bezahldialog.
    test('activates a draft event without any payment step', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const eventName = unique('Aktivierung');
      await eventsPage.createEvent({ name: eventName, startDate: todayKey() });

      await eventsPage.rowAction(eventName, 'Aktivieren');
      await eventsPage.expectStatus(eventName, 'Aktiv');
      await expect(eventsPage.modal).toHaveCount(0);

      // Die Seitenleiste zeigt die aktive Veranstaltung.
      await expect(adminPage.getByRole('complementary').getByRole('link', { name: new RegExp(eventName) })).toBeVisible();
    });

    test('can switch an event to test mode and deactivate it', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const eventName = unique('Testlauf');
      await eventsPage.createEvent({ name: eventName, startDate: todayKey() });

      await eventsPage.rowAction(eventName, 'Testmodus');
      await eventsPage.expectStatus(eventName, 'Testmodus');

      await eventsPage.rowAction(eventName, 'Deaktivieren');
      await eventsPage.expectStatus(eventName, 'Inaktiv');
    });

    test('only one event is active at a time', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const first = unique('Erstes');
      await eventsPage.createEvent({ name: first, startDate: todayKey() });
      await eventsPage.rowAction(first, 'Aktivieren');
      await eventsPage.expectStatus(first, 'Aktiv');

      const second = unique('Zweites');
      await eventsPage.createEvent({ name: second, startDate: todayKey() });
      await eventsPage.rowAction(second, 'Aktivieren');
      await eventsPage.expectStatus(second, 'Aktiv');
      await eventsPage.expectStatus(first, 'Inaktiv');
    });
  });

  test.describe('Event Deletion', () => {
    test('can delete an event', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const eventName = unique('Loeschen');
      await eventsPage.createEvent({ name: eventName, startDate: todayKey() });

      await eventsPage.rowAction(eventName, 'Löschen');
      await expect(eventsPage.modal.getByRole('heading', { name: 'Veranstaltung löschen' })).toBeVisible();
      await eventsPage.modal.getByRole('button', { name: 'Löschen' }).click();

      await expect(eventsPage.modal).toHaveCount(0);
      await expect(eventsPage.row(eventName)).toHaveCount(0);

      // Auch nach dem Neuladen weg — nicht nur aus dem Cache genommen.
      await adminPage.reload();
      await expect(adminPage.getByRole('heading', { name: 'Veranstaltungen', level: 1 })).toBeVisible();
      await expect(adminPage.getByText(eventName)).toHaveCount(0);
    });

    test('cancelling the delete dialog keeps the event', async ({ adminPage }) => {
      const eventsPage = new EventsPage(adminPage);
      await eventsPage.goto();

      const eventName = unique('Behalten');
      await eventsPage.createEvent({ name: eventName, startDate: todayKey() });

      await eventsPage.rowAction(eventName, 'Löschen');
      await eventsPage.modal.getByRole('button', { name: 'Abbrechen' }).click();
      await expect(eventsPage.modal).toHaveCount(0);
      await expect(eventsPage.row(eventName)).toBeVisible();
    });
  });
});
