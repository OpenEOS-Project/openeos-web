import { expect, test } from '@playwright/test';

import {
  addSupportFiles,
  formatFileSize,
  isPreviewableImage,
  SUPPORT_MAX_FILE_BYTES,
} from '@/lib/support-attachments';

/** Stand-in for a browser File: name, size and type are all the helper reads. */
const file = (name: string, size = 10, type = '') => ({ name, size, type }) as File;

test.describe('addSupportFiles', () => {
  test('takes up to three allowed files and skips duplicates', () => {
    const first = addSupportFiles([], [file('bild.png'), file('rechnung.PDF')]);
    expect(first.problem).toBeNull();
    expect(first.files.map((f) => f.name)).toEqual(['bild.png', 'rechnung.PDF']);

    const again = addSupportFiles(first.files, [file('bild.png'), file('notiz.txt')]);
    expect(again.problem).toBeNull();
    expect(again.files.map((f) => f.name)).toEqual(['bild.png', 'rechnung.PDF', 'notiz.txt']);
  });

  test('a fourth file is too many; the list stays as it was', () => {
    const three = [file('a.png'), file('b.png'), file('c.png')];
    const result = addSupportFiles(three, [file('d.png')]);
    expect(result.problem).toEqual({ kind: 'tooMany', max: 3 });
    expect(result.files).toBe(three);
  });

  test('size, empty files and types are checked before upload', () => {
    expect(addSupportFiles([], [file('gross.pdf', SUPPORT_MAX_FILE_BYTES + 1)]).problem).toEqual({
      kind: 'tooLarge',
      filename: 'gross.pdf',
      maxMb: 5,
    });
    expect(addSupportFiles([], [file('leer.txt', 0)]).problem).toEqual({ kind: 'empty', filename: 'leer.txt' });
    for (const name of ['setup.exe', 'seite.html', 'logo.svg', 'archiv.zip', 'README']) {
      expect(addSupportFiles([], [file(name)]).problem).toEqual({ kind: 'type', filename: name });
    }
  });
});

test('previews only for images the browser shows', () => {
  expect(isPreviewableImage(file('a.JPG'))).toBe(true);
  expect(isPreviewableImage(file('a.heic'))).toBe(false);
  expect(isPreviewableImage(file('a.pdf'))).toBe(false);
});

test('formatFileSize', () => {
  expect(formatFileSize(0)).toBe('');
  expect(formatFileSize(512)).toBe('512 B');
  expect(formatFileSize(2048)).toBe('2 KB');
  expect(formatFileSize(3.5 * 1024 * 1024)).toBe('3.5 MB');
});
