/**
 * Pure helpers shared by the blog post and compare page templates (Pencil
 * frames `p2Cn0` / `o7JIt` and `R0CZK` / `NOeCq`). No `fs`, so the page and
 * its tests can both import them.
 */

/** A heading id the way rehype-slug (github-slugger) writes it, for the ASCII
 *  and accented headings our content uses: lowercase, punctuation dropped,
 *  spaces to hyphens. Used where the page renders an H2 itself rather than
 *  through MDX, so the TOC and any `#anchor` links keep resolving. */
export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/**
 * The `## ` and `### ` headings of an MDX body, outside fenced code, with the
 * ids rehype-slug gives them. Link and emphasis markup is dropped from the
 * text. The blog search indexes them; a guide's `## ` sections are its steps.
 */
export function postHeadings(content: string): { level: 2 | 3; text: string; id: string }[] {
  const out: { level: 2 | 3; text: string; id: string }[] = [];
  let inFence = false;
  for (const line of content.split('\n')) {
    if (line.startsWith('```')) inFence = !inFence;
    if (inFence) continue;
    const m = /^(##|###) (.+)$/.exec(line);
    if (!m) continue;
    const text = m[2]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .trim();
    out.push({ level: m[1] === '##' ? 2 : 3, text, id: slugifyHeading(text) });
  }
  return out;
}

/** The anchor of one FAQ answer on a post page, so a question can link straight to it. */
export function faqAnchor(question: string): string {
  return `faq-${slugifyHeading(question)}`;
}

/** "Buffer MCP vs Antwork (2026): Posting From…" → "Buffer MCP vs Antwork".
 *  The breadcrumb and the related cards need a name, not the SEO headline. */
export function shortTitleOf(post: { title: string; shortTitle?: string }): string {
  if (post.shortTitle) return post.shortTitle;
  return post.title.split(/ \(|: /)[0].trim();
}

/**
 * Lift one `## heading` section out of an MDX body. The compare template puts
 * the comparison table in a full-width band above the three-column article,
 * so the section has to render separately; everything else stays in order.
 *
 * Returns null when the heading is not found, and the page falls back to
 * rendering the body whole.
 */
export function splitSection(
  content: string,
  heading: string
): { before: string; section: string; after: string } | null {
  const lines = content.split('\n');
  let inFence = false;
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('```')) inFence = !inFence;
    if (inFence) continue;
    if (start === -1) {
      if (line.trim() === `## ${heading}`) start = i;
    } else if (/^##? /.test(line)) {
      end = i;
      break;
    }
  }
  if (start === -1) return null;
  return {
    before: lines.slice(0, start).join('\n'),
    // The heading line itself is dropped: the page renders it, with the legend
    // beside it, which an MDX heading cannot carry.
    section: lines.slice(start + 1, end).join('\n'),
    after: lines.slice(end).join('\n'),
  };
}

/**
 * Cut an MDX body where its second `## ` section starts, so a blog post can
 * put a CTA after its first section (#3242). Fenced code is skipped. Returns
 * null when the body has fewer than two sections, and the page renders it
 * whole.
 */
export function splitAfterFirstSection(content: string): { before: string; after: string } | null {
  const lines = content.split('\n');
  let inFence = false;
  let seen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('```')) inFence = !inFence;
    if (inFence || !line.startsWith('## ')) continue;
    seen += 1;
    if (seen === 2) {
      return { before: lines.slice(0, i).join('\n'), after: lines.slice(i).join('\n') };
    }
  }
  return null;
}

/**
 * Put `block` where an MDX body's first `## ` section starts, after its
 * intro, so the post layout can add a component there (#154). Fenced code is
 * skipped. With no section the block goes first.
 */
export function insertBeforeFirstSection(content: string, block: string): string {
  const lines = content.split('\n');
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('```')) inFence = !inFence;
    if (inFence || !line.startsWith('## ')) continue;
    return [...lines.slice(0, i), '', block, '', ...lines.slice(i)].join('\n');
  }
  return `${block}\n\n${content}`;
}

/** The cell text the compare tables use when a vendor's page is silent. Both
 *  locales, matched exactly, so "Not stated. Plans from $19" stays prose. */
export const NOT_STATED_CELLS = ['Not stated', 'No indicado'];

export function hasNotStatedCell(markdown: string): boolean {
  return markdown.split('\n').some(
    (line) =>
      line.trim().startsWith('|') &&
      line
        .split('|')
        .map((c) => c.trim())
        .some((c) => NOT_STATED_CELLS.includes(c))
  );
}

/** Body rows of the first GFM table in a markdown chunk. */
export function countTableRows(markdown: string): number {
  const rows = markdown.split('\n').filter((l) => l.trim().startsWith('|'));
  // header + delimiter row
  return Math.max(0, rows.length - 2);
}

/**
 * The takeaways strip sets each item as a short head over a body, but `tldr`
 * is a list of plain sentences. When an item opens with a short sentence, that
 * sentence is the head; otherwise the whole item is body. The text itself is
 * never rewritten.
 */
export function splitTakeaway(item: string): { head?: string; body: string } {
  const match = item.match(/^([\s\S]{8,80}?[.?!])\s+([\s\S]+)$/);
  if (!match) return { body: item };
  return { head: match[1], body: match[2] };
}

/** "11 min read" (reading-time's English string) → 11. */
export function readingMinutes(readingTime: string): number {
  const n = parseInt(readingTime, 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** Vendor names that have a `<Vendor name="…">` block, so the short-answer
 *  card can link a pick to its block. */
export function vendorBlockNames(content: string): Set<string> {
  const names = new Set<string>();
  for (const m of content.matchAll(/<Vendor\s[^>]*name="([^"]+)"/g)) names.add(m[1]);
  return names;
}
