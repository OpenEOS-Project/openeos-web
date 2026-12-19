import { expect, test } from '@playwright/test';

import { initials } from '@/lib/initials';
import { waiterInitials } from '@/lib/waiters';
import { getInitials } from '@/components/ui/avatar/utils';

test.describe('initials', () => {
  test('first letter of the first and the last word', () => {
    expect(initials('Anna Maria Berger')).toBe('AB');
    expect(initials('anna')).toBe('A');
    expect(initials('  ben   huber ')).toBe('BH');
  });

  test('skips brackets and punctuation', () => {
    expect(initials('Anna (Demo)')).toBe('A');
    expect(initials('Ben Huber (Aushilfe)')).toBe('BH');
    expect(initials('„Clara“ Wolf')).toBe('CW');
    expect(initials('- Jonas -')).toBe('J');
    expect(initials('Dr. Müller')).toBe('DM');
    expect(initials('(Demo)')).toBe('D');
  });

  test('keeps digits and non-latin letters', () => {
    expect(initials('Bedienung 3')).toBe('B3');
    expect(initials('Özge Şahin')).toBe('ÖŞ');
  });

  test('empty input', () => {
    expect(initials('')).toBe('');
    expect(initials('  ()  ')).toBe('');
    expect(initials(null)).toBe('');
  });

  test('waiter badge and avatar use the same helper', () => {
    expect(waiterInitials('Anna (Demo)')).toBe('A');
    expect(getInitials('Anna (Demo)')).toBe('A');
  });
});
