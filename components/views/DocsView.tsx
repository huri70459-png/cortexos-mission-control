'use client';

import { useEffect, useState } from 'react';
import { BookOpen, FileText } from 'lucide-react';

interface DocMeta {
  slug: string;
  title: string;
}

// Minimal renderer for the docs' Markdown: headings, paragraphs, lists,
// fenced code, tables, inline code, bold and links.
function renderInline(text: string, keyPrefix: string) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={key} className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[0.85em] text-accent">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={key} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      return (
        <a
          key={key}
          href={link[2]}
          target="_blank"
          rel="noreferrer"
          className="text-accent underline decoration-accent/40 hover:decoration-accent"
        >
          {link[1]}
        </a>
      );
    }
    return part;
  });
}

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'para'; text: string };

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        code.push(lines[i].replace(/^\s{1,4}/, ''));
        i += 1;
      }
      i += 1;
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] });
      i += 1;
      continue;
    }

    const isRow = (l: string) => l.trim().startsWith('|') && l.trim().endsWith('|');
    if (isRow(line) && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
      const splitRow = (l: string) =>
        l
          .trim()
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isRow(lines[i])) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      blocks.push({ kind: 'table', head, rows });
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push({ kind: 'list', ordered: false, items });
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push({ kind: 'list', ordered: true, items });
      continue;
    }

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^\s*```/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i]) && !/^[-*]\s/.test(lines[i]) && !/^\d+\.\s/.test(lines[i])) {
      para.push(lines[i]);
      i += 1;
    }
    if (para.length > 0) blocks.push({ kind: 'para', text: para.join(' ') });
  }

  return blocks;
}

function Markdown({ content }: { content: string }) {
  const blocks = parseBlocks(content);
  return (
    <div className="space-y-3 text-sm leading-relaxed text-white">
      {blocks.map((block, bi) => {
        const key = `b-${bi}`;
        if (block.kind === 'heading') {
          const classes = ['text-2xl font-semibold text-white mt-2', 'text-lg font-semibold text-white', 'text-base font-semibold text-white', 'text-sm font-semibold text-white'];
          const cls = classes[block.level - 1] ?? classes[3];
          return (
            <h3 key={key} className={cls}>
              {renderInline(block.text, key)}
            </h3>
          );
        }
        if (block.kind === 'code') {
          return (
            <pre key={key} className="overflow-x-auto rounded-xl bg-bg/80 border border-white/[0.08] p-4 text-xs font-mono text-white">
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.kind === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag key={key} className={`space-y-1.5 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'} marker:text-accent/60`}>
              {block.items.map((item, ii) => (
                <li key={`${key}-${ii}`}>{renderInline(item, `${key}-${ii}`)}</li>
              ))}
            </ListTag>
          );
        }
        if (block.kind === 'table') {
          return (
            <div key={key} className="overflow-x-auto rounded-xl border border-white/[0.08]">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.05] text-white">
                  <tr>
                    {block.head.map((cell, ci) => (
                      <th key={`h-${ci}`} className="px-3 py-2 font-semibold">
                        {renderInline(cell, `h-${ci}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {block.rows.map((row, ri) => (
                    <tr key={`r-${ri}`}>
                      {row.map((cell, ci) => (
                        <td key={`c-${ci}`} className="px-3 py-2 align-top">
                          {renderInline(cell, `r-${ri}-${ci}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={key}>{renderInline(block.text, key)}</p>;
      })}
    </div>
  );
}

export function DocsView() {
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/docs')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((data: { docs: DocMeta[] }) => {
        if (cancelled) return;
        setDocs(data.docs);
        if (data.docs.length > 0) {
          setActiveSlug((current) => current ?? data.docs[0].slug);
        }
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeSlug) return;
    let cancelled = false;
    fetch(`/api/docs?slug=${encodeURIComponent(activeSlug)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((data: { content: string }) => {
        if (!cancelled) setContent(data.content);
      })
      .catch(() => {
        if (!cancelled) setContent(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSlug]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-accent">Documentation</p>
        <h2 className="text-2xl font-semibold text-white">Guides &amp; Specs</h2>
        <p className="text-sm text-muted">
          The full documentation shipped with the app: setup, how it works, features, specs and troubleshooting.
        </p>
      </header>

      {status === 'loading' && (
        <div className="rounded-2xl bg-surface/75 border border-white/[0.08] p-8 text-sm text-muted">
          Loading docs…
        </div>
      )}

      {status === 'error' && (
        <div className="rounded-2xl bg-crit/10 border border-crit/30 p-5 text-sm text-white/95">
          Documentation files could not be loaded. If you run the app from a checkout, make sure the{' '}
          <code className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono">docs/</code> folder sits next to the app root.
        </div>
      )}

      {status === 'ready' && (
        <div className="grid gap-4 lg:grid-cols-[240px_1fr] items-start">
          <nav className="rounded-2xl bg-surface/75 border border-white/[0.08] p-2 space-y-1" aria-label="Documentation pages">
            {docs.map((doc) => {
              const active = doc.slug === activeSlug;
              return (
                <button
                  key={doc.slug}
                  type="button"
                  onClick={() => setActiveDoc(setActiveSlug, doc.slug)}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors min-h-[44px] ${
                    active
                      ? 'bg-accent-strong/20 text-accent border border-accent/30'
                      : 'text-white/95 border border-transparent hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {active ? <BookOpen className="h-4 w-4 shrink-0" /> : <FileText className="h-4 w-4 shrink-0" />}
                  {doc.title}
                </button>
              );
            })}
          </nav>

          <article className="rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:p-6 min-w-0">
            {content ? (
              <Markdown content={content} />
            ) : (
              <p className="text-sm text-muted">Loading page…</p>
            )}
          </article>
        </div>
      )}
    </div>
  );
}

function setActiveDoc(setter: (slug: string) => void, slug: string) {
  setter(slug);
}
