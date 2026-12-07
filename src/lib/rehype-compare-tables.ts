import { NOT_STATED_CELLS } from '@/lib/article-content';

/**
 * Dresses MDX tables for the compare/blog templates (Pencil `UL0HX`, mobile
 * `ulQff`) without changing what they say.
 *
 * - every body cell gets `data-label` = its column header, so below 640px the
 *   same `<table>` restacks into one card per row (CSS in globals.css,
 *   `.cmp-table`). One table in the HTML, so crawlers and screen readers see
 *   the real thing and there is no second copy of the data to drift.
 * - a cell that reads exactly "Not stated" / "No indicado" becomes the muted
 *   chip.
 * - in the Open source column, "Yes, AGPL-3.0" / "Sí, …" gets a check and
 *   ink weight, and a plain "No" is muted, so the two open tools stand out.
 * - the row whose first cell is Antwork gets the accent fill and an OURS chip.
 * - a first-cell link gets a small "Source ↗" (or "Docs ↗" for ours) label.
 *
 * Hand-rolled walk over the hast tree rather than `unist-util-visit`: it is
 * four node types, and the dependency is not one this repo declares.
 */

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export interface CompareTableLabels {
  ours: string;
  source: string;
  docs: string;
}

/** The column the compare tables use for a tool's licence. */
const OPEN_SOURCE_HEADERS = ['Open source', 'Código abierto'];
const OPEN_SOURCE_YES = /^(Yes|Sí),/;

const textOf = (node: HastNode): string =>
  node.type === 'text' ? node.value ?? '' : (node.children ?? []).map(textOf).join('');

const el = (tagName: string, className: string, text: string): HastNode => ({
  type: 'element',
  tagName,
  properties: { className: [className] },
  children: [{ type: 'text', value: text }],
});

const childEls = (node: HastNode, tag: string) =>
  (node.children ?? []).filter((c) => c.type === 'element' && c.tagName === tag);

function addClass(node: HastNode, className: string) {
  node.properties = node.properties ?? {};
  const existing = node.properties.className;
  const list = Array.isArray(existing) ? existing : existing ? [String(existing)] : [];
  node.properties.className = [...list, className];
}

function dressTable(table: HastNode, labels: CompareTableLabels) {
  addClass(table, 'cmp-table');
  const thead = childEls(table, 'thead')[0];
  const headerRow = thead ? childEls(thead, 'tr')[0] : undefined;
  const headers = headerRow ? childEls(headerRow, 'th').map((th) => textOf(th).trim()) : [];

  for (const tbody of childEls(table, 'tbody')) {
    for (const tr of childEls(tbody, 'tr')) {
      const cells = childEls(tr, 'td');
      cells.forEach((td, i) => {
        td.properties = { ...(td.properties ?? {}), dataLabel: headers[i] ?? '' };
        const text = textOf(td).trim();
        if (i === 0) return;
        if (NOT_STATED_CELLS.includes(text)) {
          td.children = [el('span', 'cmp-na', text)];
        } else if (OPEN_SOURCE_HEADERS.includes(headers[i] ?? '')) {
          td.children = [el('span', OPEN_SOURCE_YES.test(text) ? 'cmp-val cmp-yes' : 'cmp-val cmp-no', text)];
        } else {
          // One box for the value, so the phone layout (label | value) does
          // not split "text (link) text" into three flex items.
          td.children = [{ type: 'element', tagName: 'span', properties: { className: ['cmp-val'] }, children: td.children ?? [] }];
        }
      });

      const first = cells[0];
      if (!first) continue;
      const ours = textOf(first).trim() === 'Antwork';
      if (ours) addClass(tr, 'cmp-ours');
      const link = (first.children ?? []).find((c) => c.type === 'element' && c.tagName === 'a');
      if (link) {
        link.children = [
          el('span', 'cmp-name', textOf(link)),
          el('span', ours ? 'cmp-src cmp-src-ours' : 'cmp-src', `${ours ? labels.docs : labels.source} ↗`),
        ];
      }
      if (ours) first.children = [...(first.children ?? []), el('span', 'cmp-chip', labels.ours)];
    }
  }
}

function walk(node: HastNode, labels: CompareTableLabels) {
  if (node.type === 'element' && node.tagName === 'table') {
    dressTable(node, labels);
    return;
  }
  for (const child of node.children ?? []) walk(child, labels);
}

export function rehypeCompareTables(labels: CompareTableLabels) {
  return () => (tree: HastNode) => walk(tree, labels);
}
