'use client';

import { useLayoutEffect, useRef } from 'react';

import { supportApi } from '@/lib/api-client';

/** Blob URLs of loaded inline images, per attachment, for the session. */
const imageCache = new Map<string, Promise<string>>();

function loadImage(
  organizationId: string,
  ticketId: string,
  articleId: string,
  attachmentId: number
) {
  const key = `${organizationId}/${ticketId}/${articleId}/${attachmentId}`;
  let pending = imageCache.get(key);
  if (!pending) {
    pending = supportApi
      .ticketAttachment(organizationId, ticketId, articleId, attachmentId)
      .then(({ blob }) => URL.createObjectURL(blob));
    // A failed load may be retried on the next render.
    pending.catch(() => imageCache.delete(key));
    imageCache.set(key, pending);
  }
  return pending;
}

/**
 * Renders a message body. The HTML comes sanitized from the API (strict
 * allowlist, no styles/scripts/external images, see zammad-content.ts in
 * the API); inline images only carry `data-attachment-id` and are loaded
 * here through the authorized attachment endpoint as blob URLs.
 *
 * The markup is set here rather than by React so re-renders (polling,
 * new replies) never reset the loaded images.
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

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.innerHTML = html;
    let cancelled = false;
    root.querySelectorAll<HTMLImageElement>('img[data-attachment-id]').forEach((img) => {
      const attachmentId = Number(img.dataset.attachmentId);
      if (!Number.isFinite(attachmentId)) return;
      img.classList.add('support-inline-img--loading');
      loadImage(organizationId, ticketId, articleId, attachmentId)
        .then((url) => {
          if (cancelled) return;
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
    };
  }, [html, organizationId, ticketId, articleId]);

  return <div ref={ref} className="support-html" />;
}
