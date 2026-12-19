import type { Page, Request, Route } from '@playwright/test';

import { test, expect } from '../fixtures/auth.fixture';

/*
 * Support mit Ticketsystem (Zammad): Anhänge, „Beantwortet“, Ungelesen-
 * Hinweis in Liste und Seitenleiste, und dass /admin/support Mitglieder
 * zurückschickt statt endlos abzufragen.
 *
 * Die Suite läuft gegen eine eigenständige Installation ohne Zammad. Die
 * Antworten der Support-Endpunkte sind deshalb nachgebildet (wie Zammad sie
 * über die API liefern würde); für die Seitenleiste wird der gehostete
 * Betrieb vorgetäuscht, weil „Support“ nur dort erscheint.
 */

const TICKET_ID = '11111111-1111-4111-8111-111111111111';
const CLOSED_ID = '22222222-2222-4222-8222-222222222222';
/** A real 1×1 PNG, so the preview has something to show. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const now = Date.now();
const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

const summary = (overrides: Record<string, unknown> = {}) => ({
  id: TICKET_ID,
  number: '24050',
  title: 'E2E Verein: Drucker druckt nicht',
  status: 'open',
  delivery: 'delivered',
  active: true,
  createdAt: iso(60),
  lastActivityAt: iso(5),
  createdByName: 'Max Mitglied',
  own: true,
  answered: true,
  unread: true,
  ...overrides,
});

const detail = (extraMessages: unknown[] = []) => ({
  ...summary({ unread: false }),
  historyUnavailable: false,
  messages: [
    {
      id: '501',
      author: 'customer',
      authorName: 'Max Mitglied',
      own: true,
      createdAt: iso(60),
      html: '<p>Der Drucker druckt nicht.</p>',
      channel: 'web',
      attachments: [],
      delivery: 'delivered',
    },
    {
      id: '502',
      author: 'support',
      authorName: null,
      own: false,
      createdAt: iso(5),
      html: '<p>Bitte schick uns ein Foto vom Drucker.</p>',
      channel: 'note',
      attachments: [],
      delivery: 'delivered',
    },
    ...extraMessages,
  ],
});

interface Captured {
  contentType: string;
  body: string;
}

function capture(request: Request): Captured {
  return {
    contentType: request.headers()['content-type'] ?? '',
    body: request.postDataBuffer()?.toString('latin1') ?? '',
  };
}

/** Support-Endpunkte nachbilden; gibt die gesendeten Anfragen zurück. */
async function mockSupport(page: Page, options: { hosted?: boolean; unread?: number } = {}) {
  const sent: { created: Captured[]; replies: Captured[]; unread: number } = {
    created: [],
    replies: [],
    unread: 0,
  };
  const json = (route: Route, data: unknown) => route.fulfill({ json: { data } });

  if (options.hosted) {
    await page.route(/\/setup\/status$/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { data: Record<string, unknown> };
      body.data = {
        ...body.data,
        deployment: { mode: 'saas', billingEnabled: true, multiTenant: true },
      };
      await route.fulfill({ response, json: body });
    });
  }
  await page.route(/\/organizations\/[0-9a-f-]{36}\/support$/, (route) =>
    json(route, { prioritySupport: false, messages: [], ticketing: true }),
  );
  await page.route(/\/organizations\/[0-9a-f-]{36}\/support\/emergency$/, (route) =>
    json(route, { phone: null, telUri: null, eventIds: [] }),
  );
  await page.route(/\/organizations\/[0-9a-f-]{36}\/support\/unread$/, (route) => {
    sent.unread += 1;
    return json(route, {
      count: options.unread ?? 1,
      ticketIds: options.unread === 0 ? [] : [TICKET_ID],
    });
  });
  await page.route(/\/organizations\/[0-9a-f-]{36}\/support\/tickets$/, (route) => {
    if (route.request().method() === 'POST') {
      sent.created.push(capture(route.request()));
      return json(route, summary({ id: TICKET_ID, answered: false, unread: false, status: 'new' }));
    }
    return json(route, {
      ticketing: true,
      prioritySupport: false,
      scope: 'own',
      legacyChat: null,
      tickets: [
        summary(),
        summary({
          id: CLOSED_ID,
          number: '24040',
          title: 'E2E Verein: Rechnung',
          status: 'closed',
          active: false,
          answered: false,
          unread: false,
          lastActivityAt: iso(3000),
        }),
      ],
    });
  });
  const replyMessage = {
    id: '503',
    author: 'customer',
    authorName: 'Max Mitglied',
    own: true,
    createdAt: new Date().toISOString(),
    html: '<p>Hier das Foto.</p>',
    channel: 'web',
    attachments: [{ id: 901, filename: 'drucker.png', size: PNG.length, contentType: 'image/png' }],
    delivery: 'delivered',
  };
  // After a reply the history contains it (the list refresh reloads it too).
  await page.route(/\/support\/tickets\/[0-9a-f-]{36}\/replies$/, (route) => {
    sent.replies.push(capture(route.request()));
    return json(route, detail([replyMessage]));
  });
  await page.route(/\/support\/tickets\/[0-9a-f-]{36}$/, (route) =>
    json(route, detail(sent.replies.length > 0 ? [replyMessage] : [])),
  );
  return sent;
}

test.describe('Support tickets', () => {
  test('list and navigation show the unread reply and "answered"', async ({ memberPage: page }) => {
    await mockSupport(page, { hosted: true });
    await page.goto('/support');

    const rows = page.getByTestId('ticket-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByTestId('ticket-unread')).toBeVisible();
    await expect(rows.first().getByTestId('ticket-status-answered')).toHaveText('Beantwortet');
    await expect(rows.nth(1).getByTestId('ticket-unread')).toHaveCount(0);
    await expect(rows.nth(1).getByTestId('ticket-status-closed')).toBeVisible();

    const badge = page.getByTestId('nav-support-unread');
    await expect(badge).toHaveText('1');
    await expect(badge.locator('[aria-label]')).toHaveAttribute('aria-label', '1 neue Antwort');
  });

  test('new request with a screenshot goes out as multipart', async ({ memberPage: page }) => {
    const sent = await mockSupport(page);
    await page.goto('/support?new=1');
    const form = page.getByTestId('new-ticket-form');
    await expect(form).toBeVisible();

    const input = form.getByTestId('support-file-input');
    // Wrong type: named, nothing added.
    await input.setInputFiles({ name: 'tool.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await expect(form.getByTestId('support-file-error')).toContainText('tool.exe');
    await expect(form.getByTestId('support-file')).toHaveCount(0);

    await input.setInputFiles({ name: 'drucker.png', mimeType: 'image/png', buffer: PNG });
    await expect(form.getByTestId('support-file-error')).toHaveCount(0);
    await expect(form.getByTestId('support-file')).toHaveCount(1);
    const thumb = form.getByTestId('support-file').locator('img');
    await expect(thumb).toBeVisible();
    await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);

    // Four files are one too many.
    await input.setInputFiles([
      { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('a') },
      { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('b') },
      { name: 'c.txt', mimeType: 'text/plain', buffer: Buffer.from('c') },
    ]);
    await expect(form.getByTestId('support-file-error')).toHaveText('Höchstens 3 Dateien je Nachricht.');
    await expect(form.getByTestId('support-file')).toHaveCount(1);

    await form.getByLabel('Deine Nachricht').fill('Der Drucker in der Küche druckt nicht.');
    await form.getByRole('button', { name: 'Anfrage senden' }).click();
    await expect.poll(() => sent.created.length).toBe(1);

    const [request] = sent.created;
    expect(request.contentType).toContain('multipart/form-data');
    expect(request.body).toContain('name="body"');
    expect(request.body).toContain('Der Drucker in der K');
    expect(request.body).toContain('name="files"; filename="drucker.png"');
    await expect(page.getByTestId('ticket-conversation')).toBeVisible();
  });

  test('reply with an attachment; removing a file before sending', async ({ memberPage: page }) => {
    const sent = await mockSupport(page);
    await page.goto(`/support?ticket=${TICKET_ID}`);
    const conversation = page.getByTestId('ticket-conversation');
    await expect(conversation.getByTestId('message-support')).toContainText('Foto vom Drucker');
    await expect(conversation.getByTestId('ticket-status-answered')).toBeVisible();

    const input = conversation.getByTestId('support-file-input');
    await input.setInputFiles([
      { name: 'drucker.png', mimeType: 'image/png', buffer: PNG },
      { name: 'falsch.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') },
    ]);
    await expect(conversation.getByTestId('support-file')).toHaveCount(2);
    await conversation.getByRole('button', { name: 'falsch.pdf entfernen' }).click();
    await expect(conversation.getByTestId('support-file')).toHaveCount(1);

    await conversation.getByLabel('Antwort schreiben…').fill('Hier das Foto.');
    await conversation.getByRole('button', { name: 'Senden' }).click();
    await expect.poll(() => sent.replies.length).toBe(1);

    const [request] = sent.replies;
    expect(request.contentType).toContain('multipart/form-data');
    expect(request.body).toContain('Hier das Foto.');
    expect(request.body).toContain('filename="drucker.png"');
    expect(request.body).not.toContain('falsch.pdf');
    // Sent: the picker is empty again, the new message shows its file.
    await expect(conversation.getByTestId('support-file')).toHaveCount(0);
    await expect(conversation.getByRole('button', { name: /drucker\.png/ })).toBeVisible();
  });

  test('a reply without files stays JSON', async ({ memberPage: page }) => {
    const sent = await mockSupport(page);
    await page.goto(`/support?ticket=${TICKET_ID}`);
    const conversation = page.getByTestId('ticket-conversation');
    await conversation.getByLabel('Antwort schreiben…').fill('Danke!');
    await conversation.getByRole('button', { name: 'Senden' }).click();
    await expect.poll(() => sent.replies.length).toBe(1);
    expect(sent.replies[0].contentType).toContain('application/json');
    expect(JSON.parse(sent.replies[0].body)).toEqual({ body: 'Danke!' });
  });

  test('/admin/support sends members back instead of polling', async ({ memberPage: page }) => {
    let adminRequests = 0;
    // API calls only (the page's JS chunk lives under …/admin/support/ too).
    await page.route(/\/api\/admin\/support\//, (route) => {
      adminRequests += 1;
      return route.fallback();
    });
    await page.goto('/admin/support');
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.waitForTimeout(6000);
    expect(adminRequests).toBe(0);
  });
});
