'use client'

import { useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { useTranslations } from 'next-intl'

/**
 * "Copy page as Markdown": the article, as Markdown, on the clipboard.
 *
 * The reader this is for is pasting the page into an assistant, so the output
 * keeps what an assistant needs: headings, prose, lists, tables, the code of
 * every block, and link targets. It is built from the rendered article rather
 * than from the page source because most pages are assembled from translated
 * strings and computed tables; the DOM is the one place they are all final.
 *
 * A tabbed code block contributes the language currently showing, which is the
 * one the reader chose.
 */
export function CopyPageMarkdown({ title }: { title: string }) {
  const t = useTranslations('docsChrome')
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const copy = async () => {
    const article = document.querySelector<HTMLElement>('[data-docs-article]')
    if (!article) return
    const md = `# ${title}\n\n${toMarkdown(article).replace(/\n{3,}/g, '\n\n').trim()}\n`
    try {
      await navigator.clipboard.writeText(md)
    } catch {
      // error-reporting: log-only — a refused clipboard is the browser's
      // permission decision, not a defect; the button simply does not confirm.
      return
    }
    setCopied(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1600)
  }

  const Icon = copied ? Check : Copy
  return (
    <button
      type="button"
      onClick={copy}
      className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[12.5px] text-ink-soft hover:border-ink hover:text-ink transition-colors"
    >
      <Icon aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2} />
      {copied ? t('copiedPage') : t('copyPage')}
    </button>
  )
}

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof HTMLElement)) return ''
  if (node.getAttribute('aria-hidden') === 'true') return ''
  const inner = Array.from(node.childNodes).map(inline).join('')
  switch (node.tagName) {
    case 'CODE':
      return `\`${node.textContent ?? ''}\``
    case 'A': {
      const href = node.getAttribute('href')
      if (!href || href.startsWith('#')) return inner
      const abs = href.startsWith('/') ? `${window.location.origin}${href}` : href
      return `[${inner}](${abs})`
    }
    case 'STRONG':
    case 'B':
      return `**${inner}**`
    case 'BR':
      return '\n'
    default:
      return inner
  }
}

function toMarkdown(root: HTMLElement): string {
  const out: string[] = []
  const walk = (el: HTMLElement) => {
    for (const child of Array.from(el.children) as HTMLElement[]) {
      if (child.getAttribute('aria-hidden') === 'true' || child.dataset.mdSkip !== undefined) continue
      const text = child.dataset.mdText
      if (text !== undefined) {
        out.push(text)
        continue
      }
      const code = child.dataset.mdCode
      if (code !== undefined) {
        out.push('```\n' + code + '\n```')
        continue
      }
      switch (child.tagName) {
        case 'H2':
          out.push(`## ${child.textContent?.trim() ?? ''}`)
          continue
        case 'H3':
          out.push(`### ${child.textContent?.trim() ?? ''}`)
          continue
        case 'P':
          out.push(inline(child).trim())
          continue
        case 'PRE':
          out.push('```\n' + (child.textContent ?? '').replace(/\n$/, '') + '\n```')
          continue
        case 'UL':
        case 'OL':
          out.push(
            Array.from(child.children)
              .map((li, i) => `${child.tagName === 'OL' ? `${i + 1}.` : '-'} ${inline(li).trim()}`)
              .join('\n')
          )
          continue
        case 'TABLE': {
          const rows = Array.from(child.querySelectorAll('tr')).map((tr) =>
            Array.from(tr.children).map((c) => inline(c).trim().replace(/\|/g, '\\|'))
          )
          if (rows.length) {
            const [head, ...body] = rows
            out.push(
              [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...body.map((r) => `| ${r.join(' | ')} |`)].join('\n')
            )
          }
          continue
        }
      }
      if (child.dataset.md === 'callout') {
        out.push(`> ${inline(child).trim()}`)
        continue
      }
      if (child.dataset.md === 'fields') {
        out.push(
          Array.from(child.querySelectorAll<HTMLElement>('[data-md-field]'))
            .map((row) => {
              const [name, desc] = Array.from(row.children) as HTMLElement[]
              return `- ${inline(name).trim().replace(/\s+/g, ' ')}: ${inline(desc).trim()}`
            })
            .join('\n')
        )
        continue
      }
      walk(child)
    }
  }
  walk(root)
  return out.filter(Boolean).join('\n\n')
}
