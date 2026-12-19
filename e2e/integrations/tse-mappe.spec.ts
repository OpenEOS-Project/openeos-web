import type { Page, Route } from '@playwright/test';

import { test, expect } from '../fixtures/auth.fixture';
import { expectNoHorizontalOverflow, trackConsoleErrors } from '../fixtures/responsive';

/**
 * Nachschau-Mappe oben auf der Seite „Cloud-TSE“ (Kassen-Nachschau,
 * § 146b AO). Die E2E-Suite läuft gegen eine eigene Installation ohne
 * TSE; Organisation, GET …/tse und die Mappe selbst werden deshalb
 * vorgetäuscht. Inhalt von PDF und ZIP testet die API.
 */

const AUTH_ME = /\/auth\/me$/;
const ORG_DETAIL = /\/organizations\/[0-9a-f-]{36}$/;
const ORG_TSE = /\/organizations\/[0-9a-f-]{36}\/tse$/;
const NACHSCHAU = /\/organizations\/[0-9a-f-]{36}\/tse\/nachschau$/;
const MAPPE_ZIP = /\/organizations\/[0-9a-f-]{36}\/tse\/nachschau\/mappe\.zip\?/;
const VD_PDF = /\/organizations\/[0-9a-f-]{36}\/tse\/nachschau\/verfahrensdokumentation\.pdf$/;

const SERIAL = '559ce13acc7ed2922554d94e17ebf9669f5c6cd956b1306a3d00d705ab08e164';

const unit = {
  id: '1f157cdf-0104-4271-833a-2a3b8bdf3ae2',
  provider: 'swissbit',
  state: 'deactivated',
  serialNumber: SERIAL,
  clientId: 'OEOS-3C620C9FEDE6',
  productType: '850007',
  trigger: 'auto',
  triggerEventId: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  activatedAt: '2026-12-01T09:00:00.000Z',
  failedAt: null,
  deactivatedAt: '2026-12-08T19:00:00.000Z',
  deactivationReason: null,
  plannedDeactivationAt: null,
  postponements: [],
  keeps: [],
  certificationId: 'BSI-K-TR-0612-2024',
  certificateExpiresAt: null,
  signatureAlgorithm: null,
  logTimeFormat: null,
  publicKey: null,
  lastError: null,
};

const overview = {
  hasTse: true,
  generatedAt: '2026-12-19T10:00:00.000Z',
  organization: {
    name: 'E2E Verein',
    legalName: 'E2E Verein e.V.',
    addressLines: ['Hauptstraße 1', '79100 Freiburg'],
    taxNumber: '06/123/45678',
    vatId: null,
    wIdNr: null,
    country: 'DE',
  },
  register: {
    clientId: 'OEOS-3C620C9FEDE6',
    software: 'OpenEOS',
    version: '2.0.1',
    operator: 'LUXCODE by Lukas Lukic-Spitznagel',
  },
  tse: {
    current: {
      serialNumber: SERIAL,
      manufacturer: 'Swissbit AG',
      model: 'Cloud-TSE',
      certificationId: 'BSI-K-TR-0612-2024',
      certificateExpiresAt: null,
      state: 'deactivated',
      activatedAt: '2026-12-01T09:00:00.000Z',
      deactivatedAt: '2026-12-08T19:00:00.000Z',
    },
    units: [],
    firstActivatedAt: '2026-12-01T09:00:00.000Z',
  },
  establishments: [
    {
      kind: 'organization',
      name: 'E2E Verein e.V.',
      address: 'Hauptstraße 1, 79100 Freiburg',
      from: '2026-12-05T15:00:00.000Z',
      to: '2026-12-06T22:00:00.000Z',
      events: [{ name: 'Weihnachtsmarkt', startDate: '2026-12-05T15:00:00.000Z', endDate: '2026-12-06T22:00:00.000Z' }],
    },
  ],
  taxOffice: {
    mode: 'automatic',
    mandate: 'granted',
    notifications: [
      {
        id: '5d2f7a0e-9c1b-4d7e-8f60-1a2b3c4d5e6f',
        kind: 'registration',
        status: 'submitted',
        establishmentAddress: 'Hauptstraße 1, 79100 Freiburg',
        dueAt: '2027-01-05T22:59:59.000Z',
        submittedAt: '2026-12-06T08:00:00.000Z',
        transferTicket: 'eh3512d6t84ost3jxpd17km74nms0xb2',
        testMode: false,
        receiptAvailable: true,
      },
    ],
  },
  operatingMode: {
    mode: 'full',
    since: '2026-11-20T10:00:00.000Z',
    history: [{ at: '2026-11-20T10:00:00.000Z', fromMode: 'cashless', toMode: 'full', bySupport: false }],
  },
  outages: {
    total: 1,
    open: 0,
    durationMinutes: 12,
    failedTransactions: 6,
    byYear: [{ year: 2026, count: 1, durationMinutes: 12, topReason: 'E_TIMEOUT' }],
    recent: [
      {
        startedAt: '2026-12-05T18:00:00.000Z',
        endedAt: '2026-12-05T18:12:00.000Z',
        reason: 'E_TIMEOUT',
        failedCount: 6,
        serialNumber: SERIAL,
      },
    ],
  },
  contact: { email: 'kasse@e2e.example', phone: null, admins: [{ name: 'Anna Admin', email: 'anna@e2e.example' }] },
  certificateAvailable: true,
  defaultPeriod: { from: '2026-12-01', to: '2026-12-19' },
};

async function patchJson(route: Route, patch: (data: Record<string, unknown>) => Record<string, unknown>) {
  if (route.request().method() !== 'GET') return route.fallback();
  const response = await route.fetch();
  const json = await response.json();
  json.data = patch(json.data ?? {});
  await route.fulfill({ response, json });
}

async function patchJsonList(route: Route, rows: Record<string, unknown>[]) {
  if (route.request().method() !== 'GET') return route.fallback();
  const response = await route.fetch();
  const json = await response.json();
  json.data = rows;
  await route.fulfill({ response, json });
}

/**
 * Organisation in Deutschland, „Alle Funktionen“, gehostet; `withTse`:
 * mit einer früheren TSE (Verlauf), sonst ohne — dann wartet die
 * Einrichtung auf eine bezahlte Veranstaltung.
 */
async function pretend(page: Page, { withTse }: { withTse: boolean }) {
  await page.route(/\/setup\/status$/, (route) =>
    patchJson(route, (data) => ({
      ...data,
      deployment: { mode: 'saas', billingEnabled: true, multiTenant: true },
    })),
  );
  const fields = {
    country: 'DE',
    operatingMode: 'full',
    tseActive: false,
    cashAllowed: false,
    tse: {
      available: true,
      availability: 'available',
      integrationEnabled: false,
      active: false,
      state: withTse ? 'deactivated' : null,
      serialNumber: withTse ? SERIAL : null,
      clientId: withTse ? unit.clientId : null,
    },
  };
  await page.route(AUTH_ME, (route) =>
    patchJson(route, (data) => {
      const user = (data.user ?? {}) as { userOrganizations?: Array<{ organization?: Record<string, unknown> }> };
      return {
        ...data,
        user: {
          ...user,
          isSuperAdmin: false,
          userOrganizations: (user.userOrganizations ?? []).map((membership) => ({
            ...membership,
            organization: { ...(membership.organization ?? {}), ...fields },
          })),
        },
      };
    }),
  );
  await page.route(ORG_DETAIL, (route) => patchJson(route, (data) => ({ ...data, ...fields })));
  await page.route(ORG_TSE, (route) =>
    patchJson(route, (data) => ({
      ...data,
      available: true,
      availability: 'available',
      integrationEnabled: false,
      country: 'DE',
      eligibility: { ok: false, reason: 'TSE_REQUIRES_PAID_EVENT', availableFrom: null, event: null },
      unit: withTse ? unit : null,
      history: withTse ? [unit] : [],
    })),
  );
  await page.route(NACHSCHAU, (route) => route.fulfill({ json: { data: overview } }));
}

test.describe('Nachschau-Mappe on the Cloud-TSE page', () => {
  test('shows the overview at the top and downloads ZIP and PDF', async ({ adminPage }) => {
    const errors = trackConsoleErrors(adminPage);
    await pretend(adminPage, { withTse: true });
    let mappeUrl = '';
    await adminPage.route(MAPPE_ZIP, (route) => {
      mappeUrl = route.request().url();
      return route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="Nachschau-Mappe_e2e_2026-12-01_2026-12-19.zip"',
          'Access-Control-Expose-Headers': 'Content-Disposition',
        },
        body: Buffer.from('PK\u0005\u0006' + '\u0000'.repeat(18), 'binary'),
      });
    });
    await adminPage.route(VD_PDF, (route) =>
      route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="Verfahrensdokumentation_e2e_2026-12-19.pdf"',
          'Access-Control-Expose-Headers': 'Content-Disposition',
        },
        body: '%PDF-1.3\n%%EOF\n',
      }),
    );

    await adminPage.goto('/tse');
    const mappe = adminPage.getByTestId('tse-mappe');
    await expect(mappe.getByRole('heading', { name: 'Nachschau-Mappe' })).toBeVisible();
    // Ganz oben: vor der Einrichtung und der Kassen-Nachschau.
    const cards = adminPage.locator('[data-testid="tse-integration"] > *');
    await expect(cards.first()).toHaveAttribute('data-testid', 'tse-mappe');

    await expect(mappe.getByTestId('mappe-register')).toContainText('OEOS-3C620C9FEDE6');
    await expect(mappe.getByTestId('mappe-tse')).toContainText('Swissbit AG, Cloud-TSE');
    await expect(mappe.getByTestId('mappe-tse')).toContainText(SERIAL);
    await expect(mappe.getByTestId('mappe-tse')).toContainText('BSI-K-TR-0612-2024');
    await expect(mappe.getByTestId('mappe-mode')).toContainText('„Alle Funktionen“');
    await expect(mappe.getByTestId('mappe-establishments')).toContainText('Hauptstraße 1, 79100 Freiburg');
    await expect(mappe.getByTestId('mappe-notifications')).toContainText('eh3512d6t84ost3jxpd17km74nms0xb2');
    await expect(mappe.getByTestId('mappe-outages')).toContainText('1 Ausfall');
    await expect(mappe).toContainText('LUXCODE by Lukas Lukic-Spitznagel');
    await expect(mappe.getByTestId('mappe-from')).toHaveValue('2026-12-01');

    const zipDownload = adminPage.waitForEvent('download');
    await mappe.getByTestId('mappe-download-zip').click();
    expect((await zipDownload).suggestedFilename()).toBe('Nachschau-Mappe_e2e_2026-12-01_2026-12-19.zip');
    expect(new URL(mappeUrl).searchParams.get('from')).toBe('2026-12-01');

    const pdfDownload = adminPage.waitForEvent('download');
    await mappe.getByTestId('mappe-download-vd').click();
    expect((await pdfDownload).suggestedFilename()).toBe('Verfahrensdokumentation_e2e_2026-12-19.pdf');

    expect(errors().filter((e) => !e.includes('401'))).toEqual([]);
  });

  for (const viewport of [
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ]) {
    test(`fits a ${viewport.width} px screen`, async ({ adminPage }) => {
      await adminPage.setViewportSize(viewport);
      await pretend(adminPage, { withTse: true });
      await adminPage.goto('/tse');
      const mappe = adminPage.getByTestId('tse-mappe');
      await expect(mappe.getByTestId('mappe-register')).toBeVisible();
      await expectNoHorizontalOverflow(adminPage);
      const box = (await mappe.boundingBox())!;
      const widest = await mappe.evaluate((card) =>
        Math.max(...[...card.querySelectorAll('*')].map((el) => el.getBoundingClientRect().right)),
      );
      expect(widest).toBeLessThanOrEqual(box.x + box.width + 1);
    });
  }

  test('without a TSE: a short hint and the procedural documentation only', async ({ adminPage }) => {
    await pretend(adminPage, { withTse: false });
    await adminPage.goto('/tse');
    await expect(adminPage.getByTestId('tse-mappe-hint')).toBeVisible();
    await expect(adminPage.getByTestId('tse-mappe')).toHaveCount(0);
    await expect(adminPage.getByTestId('tse-mappe-hint').getByTestId('mappe-download-vd')).toBeVisible();
  });

  test('390 px: the notice „Schalte zuerst eine Veranstaltung frei“ stays inside its box', async ({ adminPage }) => {
    await adminPage.setViewportSize({ width: 390, height: 844 });
    await pretend(adminPage, { withTse: false });
    // Eine noch nicht freigeschaltete Veranstaltung mit langem Namen: der
    // Knopf „„…“ freischalten“ schob Text und Knopf über den Rand.
    const start = new Date(Date.now() + 14 * 86_400_000);
    await adminPage.route(/\/organizations\/[0-9a-f-]{36}\/events$/, (route) =>
      patchJsonList(route, [
        {
          id: '7b0f3c2e-1d4a-4e5b-9c6d-0e1f2a3b4c5d',
          name: 'TSE-Test Jahresabschluss mit Weihnachtsmarkt',
          status: 'draft',
          billingStatus: 'none',
          startDate: start.toISOString(),
          endDate: new Date(start.getTime() + 86_400_000).toISOString(),
        },
      ]),
    );
    await adminPage.goto('/tse');
    const unlock = adminPage.getByTestId('tse-hint-unlock-event');
    await expect(unlock).toContainText('freischalten');
    const banner = adminPage.getByTestId('tse-hint').locator('.oe-banner');
    await expect(banner).toContainText('Schalte zuerst eine Veranstaltung frei');
    const box = (await banner.boundingBox())!;
    const widest = await banner.evaluate((el) =>
      Math.max(...[...el.querySelectorAll('*')].map((child) => child.getBoundingClientRect().right)),
    );
    expect(widest).toBeLessThanOrEqual(box.x + box.width + 1);
  });
});
