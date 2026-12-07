import { parseDocument } from 'htmlparser2'
import type { AnyNode, Element } from 'domhandler'

/**
 * A rendered page as Markdown, for agents that ask for `<page>.md` or send
 * `Accept: text/markdown` (#3295), and for the docs' "Copy page as Markdown"
 * button.
 *
 * It reads the page's own HTML rather than a second copy of its content:
 * most public pages are assembled from translated strings and from the plan
 * and limit constants, and the rendered page is the one place they are all
 * final, so the Markdown cannot say something the page does not.
 *
 * What it keeps is what an agent needs: headings, prose, lists, tables, code
 * and link targets. It drops the site chrome (header, footer, navigation,
 * sidebars), buttons, forms, images and anything `aria-hidden`. Pages steer it
 * with the attributes the docs already use:
 *   - `data-md-skip`: leave this element out;
 *   - `data-md-text="…"`: this element is that text;
 *   - `data-md-code="…"`: this element is that code block;
 *   - `data-md="callout"`: a blockquote;
 *   - `data-md="fields"` with `data-md-field` rows: `- name: description`.
 *
 * Pure and browser-safe (htmlparser2 has no Node dependency), so the docs'
 * copy button runs the same conversion on the article in the reader's tab.
 */

const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'img',
  'picture',
  'video',
  'audio',
  'iframe',
  'canvas',
  'button',
  'form',
  'input',
  'select',
  'textarea',
  'link',
  'meta',
  'head',
  'header',
  'footer',
  'nav',
  'aside',
  'dialog',
])

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'blockquote',
  'body',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'html',
  'li',
  'main',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
])

export interface HtmlToMarkdownOptions {
  /** Where relative links point, e.g. `https://antwork.io`. */
  origin: string
}

function isElement(node: AnyNode): node is Element {
  return node.type === 'tag' || node.type === 'script' || node.type === 'style'
}

function skipped(el: Element): boolean {
  const a = el.attribs
  return (
    SKIP_TAGS.has(el.name) ||
    a['aria-hidden'] === 'true' ||
    'data-md-skip' in a ||
    'hidden' in a ||
    a.role === 'dialog'
  )
}

function textContent(node: AnyNode): string {
  if (node.type === 'text') return (node as unknown as { data: string }).data
  if (!isElement(node)) return ''
  return node.children.map(textContent).join('')
}

function absolute(href: string, origin: string): string | null {
  const trimmed = href.trim()
  if (!trimmed || trimmed.startsWith('#') || /^(javascript|data):/i.test(trimmed)) return null
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  if (trimmed.startsWith('/')) return `${origin}${trimmed}`
  return trimmed
}

/**
 * Sibling nodes' inline Markdown joined. Two elements side by side with no
 * space between them (`<span>2</span><span>social accounts</span>`, as flex
 * layouts write them) get one, or the words would run together; text nodes
 * keep their own spacing, so `<a>…</a>.` stays tight.
 */
function joinInline(nodes: AnyNode[], opts: HtmlToMarkdownOptions): string {
  let out = ''
  let previousWasElement = false
  for (const node of nodes) {
    const piece = inline(node, opts)
    if (!piece) continue
    const element = isElement(node)
    if (element && previousWasElement && !/\s$/.test(out) && !/^[\s.,;:!?)]/.test(piece)) out += ' '
    out += piece
    previousWasElement = element
  }
  return out
}

const TABLE_ROLES = new Set(['table', 'grid'])
const ROW_ROLES = new Set(['row'])
const CELL_ROLES = new Set(['cell', 'gridcell', 'columnheader', 'rowheader'])

function isTable(el: Element): boolean {
  return el.name === 'table' || TABLE_ROLES.has(el.attribs.role ?? '')
}

function isRow(el: Element): boolean {
  return el.name === 'tr' || ROW_ROLES.has(el.attribs.role ?? '')
}

function isCell(el: Element): boolean {
  return el.name === 'td' || el.name === 'th' || CELL_ROLES.has(el.attribs.role ?? '')
}

function codeSpan(text: string): string {
  const fence = text.includes('`') ? '``' : '`'
  return `${fence}${text}${fence}`
}

/** One line of inline Markdown, whitespace collapsed. */
function inline(node: AnyNode, opts: HtmlToMarkdownOptions): string {
  if (node.type === 'text') return (node as unknown as { data: string }).data.replace(/\s+/g, ' ')
  if (!isElement(node) || skipped(node)) return ''
  const mdText = node.attribs['data-md-text']
  if (mdText !== undefined) return mdText
  const inner = () => joinInline(node.children, opts)
  switch (node.name) {
    case 'br':
      return ' '
    case 'code':
    case 'kbd':
    case 'samp': {
      const text = textContent(node).replace(/\s+/g, ' ').trim()
      return text ? codeSpan(text) : ''
    }
    case 'strong':
    case 'b': {
      const text = inner().trim()
      return text ? `**${text}**` : ''
    }
    case 'em':
    case 'i': {
      const text = inner().trim()
      return text ? `*${text}*` : ''
    }
    case 'a': {
      const text = inner().trim()
      const href = absolute(node.attribs.href ?? '', opts.origin)
      if (!text) return ''
      return href ? `[${text}](${href})` : text
    }
    default:
      return inner()
  }
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function isBlock(node: AnyNode): boolean {
  return (
    isElement(node) &&
    !skipped(node) &&
    (BLOCK_TAGS.has(node.name) || isTable(node) || 'data-md' in node.attribs || 'data-md-code' in node.attribs)
  )
}

/**
 * The rows of a table, each a list of cells: `<tr>`/`<td>`, or the ARIA roles
 * a grid of `div`s declares (`/pricing`'s compare table).
 */
function tableRows(table: Element, opts: HtmlToMarkdownOptions): string[][] {
  const rows: string[][] = []
  const visit = (el: Element) => {
    for (const child of el.children) {
      if (!isElement(child) || skipped(child)) continue
      if (isRow(child)) {
        rows.push(
          child.children
            .filter((c): c is Element => isElement(c) && isCell(c) && !skipped(c))
            // Backslashes are escaped with the pipes: a cell ending in `\` must not escape the separator after it.
            .map((cell) => clean(joinInline(cell.children, opts)).replace(/[\\|]/g, '\\$&'))
        )
      } else {
        visit(child)
      }
    }
  }
  visit(table)
  return rows.filter((row) => row.length > 0)
}

function table(el: Element, opts: HtmlToMarkdownOptions): string {
  const rows = tableRows(el, opts)
  if (!rows.length) return ''
  const width = Math.max(...rows.map((row) => row.length))
  const pad = (row: string[]) => [...row, ...Array(width - row.length).fill('')]
  const [head, ...body] = rows.map(pad)
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

function list(el: Element, opts: HtmlToMarkdownOptions, depth: number): string {
  const ordered = el.name === 'ol'
  const items = el.children.filter((c): c is Element => isElement(c) && c.name === 'li' && !skipped(c))
  const indent = '  '.repeat(depth)
  return items
    .map((li, i) => {
      const marker = ordered ? `${i + 1}.` : '-'
      // Nested lists go on their own indented lines; everything else is the item's text.
      const nested: string[] = []
      const own: AnyNode[] = []
      for (const child of li.children) {
        if (isElement(child) && (child.name === 'ul' || child.name === 'ol') && !skipped(child)) {
          nested.push(list(child, opts, depth + 1))
        } else {
          own.push(child)
        }
      }
      const text = blocks(own, opts, depth + 1).join(' ').replace(/\n+/g, ' ')
      return [`${indent}${marker} ${clean(text)}`, ...nested].join('\n')
    })
    .filter((line) => line.trim() !== '-' && !/^\s*\d+\.\s*$/.test(line))
    .join('\n')
}

/** One block element as Markdown, or '' when it carries nothing. */
function block(el: Element, opts: HtmlToMarkdownOptions, depth: number): string[] {
  const mdText = el.attribs['data-md-text']
  if (mdText !== undefined) return [mdText]
  const mdCode = el.attribs['data-md-code']
  if (mdCode !== undefined) return ['```\n' + mdCode.replace(/\n$/, '') + '\n```']
  if (el.attribs['data-md'] === 'callout') {
    const text = clean(joinInline(el.children, opts))
    return text ? [`> ${text}`] : []
  }
  if (el.attribs['data-md'] === 'fields') {
    const rows: string[] = []
    const visit = (node: Element) => {
      for (const child of node.children) {
        if (!isElement(child) || skipped(child)) continue
        if ('data-md-field' in child.attribs) {
          const [name, ...desc] = child.children.filter((c): c is Element => isElement(c) && !skipped(c))
          if (!name) continue
          const nameText = clean(inline(name, opts))
          const descText = clean(desc.map((d) => inline(d, opts)).join(' '))
          rows.push(descText ? `- ${nameText}: ${descText}` : `- ${nameText}`)
        } else {
          visit(child)
        }
      }
    }
    visit(el)
    return rows.length ? [rows.join('\n')] : []
  }
  if (isTable(el)) {
    const text = table(el, opts)
    return text ? [text] : []
  }
  const headingLevel = /^h([1-6])$/.exec(el.name)
  if (headingLevel) {
    const text = clean(textContent(el))
    return text ? [`${'#'.repeat(Number(headingLevel[1]))} ${text}`] : []
  }
  switch (el.name) {
    case 'hr':
      return ['---']
    case 'pre': {
      const code = textContent(el).replace(/\n$/, '')
      return code.trim() ? ['```\n' + code + '\n```'] : []
    }
    case 'ul':
    case 'ol': {
      const text = list(el, opts, 0)
      return text ? [text] : []
    }
    case 'blockquote': {
      const inner = blocks(el.children, opts, depth)
      return inner.length ? [inner.map((b) => b.replace(/^/gm, '> ')).join('\n>\n')] : []
    }
    case 'dl': {
      // `dt`/`dd` pairs, also when each pair sits in a `div` of its own.
      const lines: string[] = []
      const visit = (node: Element) => {
        for (const child of node.children) {
          if (!isElement(child) || skipped(child)) continue
          if (child.name !== 'dt' && child.name !== 'dd') {
            visit(child)
            continue
          }
          const text = clean(joinInline(child.children, opts))
          if (!text) continue
          if (child.name === 'dt') lines.push(`- **${text}**`)
          else if (lines.length && lines[lines.length - 1].startsWith('- **') && !lines[lines.length - 1].includes('**: ')) {
            lines[lines.length - 1] = `${lines[lines.length - 1]}: ${text}`
          } else {
            lines.push(`  ${text}`)
          }
        }
      }
      visit(el)
      return lines.length ? [lines.join('\n')] : []
    }
    default:
      return blocks(el.children, opts, depth)
  }
}

/**
 * A run of sibling nodes as Markdown blocks: consecutive inline content (text
 * written straight into a `div`, as most of these pages do) becomes one
 * paragraph, and each block child is converted on its own.
 */
function blocks(nodes: AnyNode[], opts: HtmlToMarkdownOptions, depth: number): string[] {
  const out: string[] = []
  let run: AnyNode[] = []
  const flush = () => {
    const text = clean(joinInline(run, opts))
    if (text) out.push(text)
    run = []
  }
  for (const node of nodes) {
    if (isBlock(node)) {
      flush()
      out.push(...block(node as Element, opts, depth))
    } else {
      run.push(node)
    }
  }
  flush()
  return out
}

function findFirst(nodes: AnyNode[], test: (el: Element) => boolean): Element | null {
  for (const node of nodes) {
    if (!isElement(node)) continue
    if (test(node)) return node
    const found = findFirst(node.children, test)
    if (found) return found
  }
  return null
}

/** Converts an HTML fragment (or a whole document's content root) to Markdown. */
export function htmlFragmentToMarkdown(html: string, opts: HtmlToMarkdownOptions): string {
  const doc = parseDocument(html)
  return blocks(doc.children, opts, 0).join('\n\n').replace(/\n{3,}/g, '\n\n').trim()
}

export interface PageMarkdownParts {
  title: string | null
  description: string | null
  canonical: string | null
  body: string
}

/**
 * A whole rendered page: its title, description and canonical URL from the
 * `<head>`, and its content as Markdown. The content is the docs article
 * (`data-docs-article`) when there is one, else `<main>`, else the `<body>`;
 * the site header, footer and navigation are dropped in every case.
 */
export function pageHtmlToMarkdown(html: string, opts: HtmlToMarkdownOptions): PageMarkdownParts {
  const doc = parseDocument(html)
  const head = findFirst(doc.children, (el) => el.name === 'head')
  const headNodes = head ? head.children : doc.children
  const titleEl = findFirst(headNodes, (el) => el.name === 'title')
  const descEl = findFirst(headNodes, (el) => el.name === 'meta' && el.attribs.name === 'description')
  const canonicalEl = findFirst(
    headNodes,
    (el) => el.name === 'link' && (el.attribs.rel ?? '').split(/\s+/).includes('canonical')
  )
  const root =
    findFirst(doc.children, (el) => 'data-docs-article' in el.attribs) ??
    findFirst(doc.children, (el) => el.name === 'main') ??
    findFirst(doc.children, (el) => el.name === 'body')
  const body = root ? blocks([root], opts, 0).join('\n\n').replace(/\n{3,}/g, '\n\n').trim() : ''
  return {
    title: titleEl ? clean(textContent(titleEl)) || null : null,
    description: descEl?.attribs.content ? clean(descEl.attribs.content) : null,
    canonical: canonicalEl?.attribs.href ?? null,
    body,
  }
}
