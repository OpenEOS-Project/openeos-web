'use client';

import { useEffect, useRef } from 'react';

import { supportApi } from '@/lib/api-client';

/**
 * Renders a message body. The HTML comes sanitized from the API (strict
 * allowlist, no styles/scripts/external images); inline images only carry
 * `data-attachment-id` and are loaded here through the authorized
 * attachment endpoint as blob URLs.
 */
export function ArticleHtml({
  html,
  organizationId,
  ticketId,
  articleId,
}: {
  html: string;
  organizationId: string;
  ticketId: string;
  articleId: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const urls: string[] = [];
    let cancelled = false;
    root.querySelectorAll<HTMLImageElement>('img[data-attachment-id]').forEach((img) => {
      const attachmentId = Number(img.dataset.attachmentId);
      if (!Number.isFinite(attachmentId)) return;
      img.classList.add('support-inline-img--loading');
      supportApi
        .ticketAttachment(organizationId, ticketId, articleId, attachmentId)
        .then(({ blob }) => {
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          urls.push(url);
          img.src = url;
          img.classList.remove('support-inline-img--loading');
        })
        .catch(() => {
          img.classList.remove('support-inline-img--loading');
          img.classList.add('support-inline-img--failed');
        });
    });
    return () => {
      cancelled = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [html, organizationId, ticketId, articleId]);

  // Sanitized server-side (strict allowlist), see the API's zammad-content.ts.
  return <div ref={ref} className="support-html" dangerouslySetInnerHTML={{ __html: html }} />;
}
