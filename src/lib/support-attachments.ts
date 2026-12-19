/**
 * Files for support requests — the same limits the API checks
 * (support-attachments.ts there), so the form can say what is wrong
 * before anything is uploaded.
 */
export const SUPPORT_MAX_FILES = 3;
export const SUPPORT_MAX_FILE_BYTES = 5 * 1024 * 1024;

export const SUPPORT_ALLOWED_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'heic',
  'pdf',
  'txt',
  'log',
  'csv',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'odt',
  'ods',
] as const;

/** For the file picker (`accept`). */
export const SUPPORT_ACCEPT = SUPPORT_ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(',');

export type SupportFileProblem =
  | { kind: 'tooMany'; max: number }
  | { kind: 'tooLarge'; filename: string; maxMb: number }
  | { kind: 'type'; filename: string }
  | { kind: 'empty'; filename: string };

function extension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Images the form shows as a small preview. */
export function isPreviewableImage(file: Pick<File, 'name' | 'type'>): boolean {
  return ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(extension(file.name));
}

/**
 * Adds `incoming` to `current`: skips exact duplicates (same name and
 * size), then checks count, size and type. Returns the new list or the
 * first problem.
 */
export function addSupportFiles(
  current: File[],
  incoming: File[],
): { files: File[]; problem: SupportFileProblem | null } {
  const next = [...current];
  for (const file of incoming) {
    if (next.some((f) => f.name === file.name && f.size === file.size)) continue;
    if (file.size === 0) return { files: current, problem: { kind: 'empty', filename: file.name } };
    if (file.size > SUPPORT_MAX_FILE_BYTES) {
      return {
        files: current,
        problem: { kind: 'tooLarge', filename: file.name, maxMb: SUPPORT_MAX_FILE_BYTES / 1024 / 1024 },
      };
    }
    if (!(SUPPORT_ALLOWED_EXTENSIONS as readonly string[]).includes(extension(file.name))) {
      return { files: current, problem: { kind: 'type', filename: file.name } };
    }
    next.push(file);
  }
  if (next.length > SUPPORT_MAX_FILES) {
    return { files: current, problem: { kind: 'tooMany', max: SUPPORT_MAX_FILES } };
  }
  return { files: next, problem: null };
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
