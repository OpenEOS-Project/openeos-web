import { expect, test } from '@playwright/test';
import { NextResponse } from 'next/server';

import { LOCALE_COOKIE_NAME, localeCookieSecureInBrowser, secureLocaleCookie } from '@/lib/locale-cookie';

function responseWithLocaleCookie(): NextResponse {
  const response = NextResponse.next();
  response.cookies.set({ name: LOCALE_COOKIE_NAME, value: 'en', path: '/', sameSite: 'lax' });
  return response;
}

test.describe('locale cookie', () => {
  test('is marked Secure when the page came over TLS', () => {
    const response = responseWithLocaleCookie();
    secureLocaleCookie(response, true);
    const header = response.headers.get('set-cookie') ?? '';
    expect(header).toContain('NEXT_LOCALE=en');
    expect(header).toMatch(/;\s*Secure/i);
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).toMatch(/Path=\//);
  });

  test('stays without Secure on plain http (self-hosted without TLS)', () => {
    const response = responseWithLocaleCookie();
    secureLocaleCookie(response, false);
    expect(response.headers.get('set-cookie') ?? '').not.toMatch(/Secure/i);
  });

  test('leaves responses without the cookie untouched', () => {
    const response = NextResponse.next();
    secureLocaleCookie(response, true);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  test('is never forced Secure on the server side of the routing config', () => {
    expect(localeCookieSecureInBrowser()).toBe(false);
  });
});
