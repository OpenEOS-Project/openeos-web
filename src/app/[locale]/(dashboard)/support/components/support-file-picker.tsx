'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { useTranslations } from 'next-intl';

import { FileText, Paperclip, X } from 'lucide-react';

import {
  addSupportFiles,
  formatFileSize,
  isPreviewableImage,
  SUPPORT_ACCEPT,
  SUPPORT_MAX_FILES,
  type SupportFileProblem,
} from '@/lib/support-attachments';

/** Small preview for a chosen image (object URL, released on unmount). */
function Thumb({ file }: { file: File }) {
  // Created in the effect (not in render/useMemo): React may run effects
  // twice in development, and a revoked URL shows as a broken image.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url) return <span className="support-file__thumb" aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element -- local object URL, not optimizable
  return <img src={url} alt="" className="support-file__thumb" />;
}

/**
 * Attach files to a new request or a reply: picker button, the chosen
 * files with preview and remove button, and what is wrong with a file
 * before anything is uploaded.
 */
export function SupportFilePicker({
  files,
  onChange,
  problem,
  onProblem,
  disabled,
  compact,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  problem: SupportFileProblem | null;
  onProblem: (problem: SupportFileProblem | null) => void;
  disabled?: boolean;
  /** Icon-only button (reply box). */
  compact?: boolean;
}) {
  const t = useTranslations('support.tickets.files');
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();

  const pick = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const result = addSupportFiles(files, Array.from(list));
    onProblem(result.problem);
    if (!result.problem) onChange(result.files);
    if (inputRef.current) inputRef.current.value = '';
  };

  const problemText = problem
    ? problem.kind === 'tooMany'
      ? t('tooMany', { max: problem.max })
      : problem.kind === 'tooLarge'
        ? t('tooLarge', { filename: problem.filename, maxMb: problem.maxMb })
        : problem.kind === 'empty'
          ? t('empty', { filename: problem.filename })
          : t('type', { filename: problem.filename })
    : null;

  return (
    <div className="support-files" data-testid="support-file-picker">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={SUPPORT_ACCEPT}
        hidden
        aria-hidden
        tabIndex={-1}
        data-testid="support-file-input"
        onChange={(e) => pick(e.target.files)}
      />
      {files.length > 0 && (
        <ul className="support-files__list">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.size}`} className="support-file" data-testid="support-file">
              {isPreviewableImage(file) ? (
                <Thumb file={file} />
              ) : (
                <FileText size={16} aria-hidden className="support-file__icon" />
              )}
              <span className="support-file__name">{file.name}</span>
              <span className="support-muted">{formatFileSize(file.size)}</span>
              <button
                type="button"
                className="support-file__remove"
                aria-label={t('remove', { name: file.name })}
                title={t('remove', { name: file.name })}
                disabled={disabled}
                onClick={() => {
                  onProblem(null);
                  onChange(files.filter((_, i) => i !== index));
                }}
              >
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="support-files__row">
        <button
          type="button"
          className={compact ? 'btn btn--ghost btn--sm support-files__add--icon' : 'btn btn--ghost btn--sm'}
          disabled={disabled || files.length >= SUPPORT_MAX_FILES}
          onClick={() => inputRef.current?.click()}
          aria-label={compact ? t('add') : undefined}
          aria-describedby={hintId}
          title={compact ? t('add') : undefined}
          data-testid="support-file-add"
        >
          <Paperclip size={14} aria-hidden />
          {!compact && <span>{t('add')}</span>}
        </button>
        <span id={hintId} className={compact ? 'sr-only' : 'support-muted support-files__hint'}>
          {t('hint')}
        </span>
      </div>
      {problemText && (
        <p className="support-files__error" role="alert" data-testid="support-file-error">
          {problemText}
        </p>
      )}
    </div>
  );
}
