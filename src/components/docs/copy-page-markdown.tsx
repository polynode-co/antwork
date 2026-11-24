'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { useTranslations } from 'next-intl'

type Converter = typeof import('@/lib/page-markdown/html-to-markdown')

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
 *
 * The conversion is `lib/page-markdown/html-to-markdown.ts`, the one that
 * serves every public page's `.md` twin (#3295). It is loaded after the page,
 * so the parser stays out of the first bundle, and ahead of the click, so the
 * clipboard write still happens inside the click (Safari refuses one that
 * waits on a network fetch).
 */
export function CopyPageMarkdown({ title }: { title: string }) {
  const t = useTranslations('docsChrome')
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const converter = useRef<Converter | null>(null)

  useEffect(() => {
    let live = true
    import('@/lib/page-markdown/html-to-markdown')
      .then((mod) => {
        if (live) converter.current = mod
      })
      .catch(() => {
        // error-reporting: log-only — a chunk that failed to load (offline, a
        // deploy in between) leaves the button inert; a reload fixes it.
      })
    return () => {
      live = false
    }
  }, [])

  const copy = async () => {
    const article = document.querySelector<HTMLElement>('[data-docs-article]')
    const convert = converter.current
    if (!article || !convert) return
    const md = `# ${title}\n\n${convert.htmlFragmentToMarkdown(article.outerHTML, { origin: window.location.origin })}\n`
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
