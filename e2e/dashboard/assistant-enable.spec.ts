import type { Page, Route } from '@playwright/test';

import { expect, test } from '../fixtures/auth.fixture';
import { createPosEvent, posAdmin } from '../fixtures/pos';

/*
 * Assistent-Funktionen bleiben aus, bis ein Admin sie einschaltet (Opt-in),
 * lassen sich aber dort einschalten, wo man sie braucht: Produktliste,
 * Reiter „Speisekarte“ im Import-Dialog, Icon-Vorschlag im Produktformular.
 * Mitglieder ohne Adminrechte sehen „Frag eine Admin-Person“ (das
 * Testmitglied hat kein Recht „Produkte“, deshalb hier nicht geprüft).
 * Ohne Anbieter auf dem Server (wie die E2E-API) erscheint nichts.
 *
 * Status und Einschalten werden vorgetäuscht (die E2E-API hat keinen
 * Anbieter); dass der Klick denselben Aufruf wie der Schalter in den
 * Einstellungen macht (PATCH …/assistant, Protokoll in der API), prüft der
 * Test über die Anfrage.
 */

const ASSISTANT = /\/organizations\/[0-9a-f-]{36}\/assistant$/;

const quota = (limit: number) => ({
  limit,
  used: 0,
  remaining: limit,
  resetAt: '2026-12-20T00:00:00+01:00',
});

async function pretendAssistant(page: Page, initial: { available: boolean; enabled: boolean }) {
  const state = { ...initial, patches: [] as unknown[] };
  const body = () => ({
    data: {
      enabled: state.enabled,
      available: state.available,
      pdfSupported: true,
      quotas: { menuImports: quota(5), classifications: quota(500) },
    },
  });
  await page.route(ASSISTANT, async (route: Route) => {
    const method = route.request().method();
    if (method === 'PATCH') {
      const patch = route.request().postDataJSON() as { enabled: boolean };
      state.patches.push(patch);
      state.enabled = patch.enabled;
      return route.fulfill({ json: body() });
    }
    if (method === 'GET') return route.fulfill({ json: body() });
    return route.fallback();
  });
  return state;
}

test.describe('assistant: enable where it is needed', () => {
  test.beforeAll(async () => {
    const admin = await posAdmin();
    await createPosEvent(admin, {
      name: `Assistent ${Date.now() % 100000}`,
      tables: { mode: 'none' },
      orderingMode: 'immediate',
      products: [{ name: 'Apfelschorle', price: 3.5 }],
    });
    await admin.api.dispose();
  });

  test('admin: one click on the products page turns it on, the import dialog then offers the menu import', async ({
    adminPage: page,
  }) => {
    const state = await pretendAssistant(page, { available: true, enabled: false });
    await page.goto('/products');

    const prompt = page.getByTestId('assistant-enable-products');
    await expect(prompt).toContainText('Speisekarte importieren?');
    await expect(prompt).toContainText('an den Anbieter des Sprachmodells');
    await expect(prompt.getByRole('link', { name: 'Datenschutzerklärung' })).toHaveAttribute(
      'href',
      /datenschutz/
    );

    // Import-Dialog: Reiter „Speisekarte“ mit Einschalten statt nur CSV.
    await page.getByRole('button', { name: 'Importieren' }).click();
    const dialog = page.locator('.import-dialog__panel');
    await dialog.getByRole('tab', { name: 'Speisekarte' }).click();
    const inDialog = dialog.getByTestId('assistant-enable-import');
    await expect(inDialog).toContainText('Speisekarte mit dem Assistenten importieren');
    await inDialog.getByRole('button', { name: 'Einschalten' }).click();

    expect(state.patches).toEqual([{ enabled: true }]);
    await expect(page.getByText('Assistent-Funktionen sind an.')).toBeVisible();
    await expect(dialog.getByTestId('assistant-enable-import')).toHaveCount(0);
    await expect(dialog.getByText('Fotos oder PDF hierher ziehen')).toBeVisible();
    await dialog.getByRole('button', { name: 'Schließen' }).first().click();
    await expect(page.getByTestId('assistant-enable-products')).toHaveCount(0);
  });

  test('admin: icon suggestions in the product form can be turned on there', async ({
    adminPage: page,
  }) => {
    const state = await pretendAssistant(page, { available: true, enabled: false });
    await page.goto('/products');
    await page.getByRole('button', { name: 'Produkt erstellen' }).click();
    const form = page.locator('.modal__panel');
    const prompt = form.getByTestId('assistant-enable-icons');
    await expect(prompt).toContainText('Passende Icons zum Produktnamen');
    await expect(form.getByRole('button', { name: 'Vorschlag' })).toHaveCount(0);
    await prompt.getByRole('button', { name: 'Einschalten' }).click();
    expect(state.patches).toEqual([{ enabled: true }]);
    await expect(form.getByRole('button', { name: 'Vorschlag' })).toBeVisible();
    await expect(form.getByTestId('assistant-enable-icons')).toHaveCount(0);
  });

  test('server without an AI provider (self-hosted): nothing to enable', async ({
    adminPage: page,
  }) => {
    await pretendAssistant(page, { available: false, enabled: false });
    await page.goto('/products');
    await expect(page.getByRole('row').filter({ hasText: 'Apfelschorle' }).first()).toBeVisible();
    await expect(page.getByTestId('assistant-enable-products')).toHaveCount(0);
    await page.getByRole('button', { name: 'Importieren' }).click();
    const dialog = page.locator('.import-dialog__panel');
    await expect(dialog.getByRole('tab', { name: 'Speisekarte' })).toHaveCount(0);
  });
});
