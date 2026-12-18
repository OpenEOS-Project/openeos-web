import { Fragment, type ReactNode } from 'react';

/**
 * Sehr kleines Markdown für Hinweistexte von Plugins (Überschriften `#`,
 * Listen `-`, `**fett**`, `*kursiv*`, Absätze). Erzeugt React-Elemente,
 * kein HTML aus dem Text.
 */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const token = m[0];
    parts.push(
      token.startsWith('**') ? (
        <strong key={i++}>{token.slice(2, -2)}</strong>
      ) : (
        <em key={i++}>{token.slice(1, -1)}</em>
      )
    );
    last = m.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function NoticeMarkdown({ text }: { text: string }) {
  const blocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const out: ReactNode[] = [];
  let list: { items: string[]; nested: boolean }[] = [];
  const flush = () => {
    if (list.length === 0) return;
    out.push(
      <ul key={`ul-${out.length}`} className="km-md__list">
        {list.map((item, i) => (
          <li key={i} className={item.nested ? 'km-md__nested' : undefined}>
            {inline(item.items.join(' '))}
          </li>
        ))}
      </ul>
    );
    list = [];
  };
  for (const block of blocks) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(block);
    const item = /^(\s*)-\s+([\s\S]*)$/.exec(block);
    if (item) {
      list.push({ items: [item[2].replace(/\n/g, ' ')], nested: item[1].length > 0 });
      continue;
    }
    flush();
    if (heading) {
      const level = heading[1].length;
      out.push(
        level === 1 ? (
          <h3 key={out.length} className="km-md__h1">
            {inline(heading[2])}
          </h3>
        ) : (
          <h4 key={out.length} className="km-md__h2">
            {inline(heading[2])}
          </h4>
        )
      );
    } else {
      out.push(
        <p key={out.length} className="km-md__p">
          {block.split('\n').map((line, i) => (
            <Fragment key={i}>
              {i > 0 && <br />}
              {inline(line)}
            </Fragment>
          ))}
        </p>
      );
    }
  }
  flush();
  return <div className="km-md">{out}</div>;
}
