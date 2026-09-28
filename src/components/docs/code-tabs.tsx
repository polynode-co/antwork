'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { DocsCopy } from '@/components/docs/docs-copy'

export interface CodeSample {
  /** Tab label: `cURL`, `Node.js`, `Python`. Code, so never translated. */
  label: string
  code: string
}

/**
 * A request in several languages, one visible at a time.
 *
 * The language a reader picks is remembered for the session, so choosing
 * Python on the create page means the next endpoint opens in Python too rather
 * than making them pick again on every block.
 */
const STORAGE_KEY = 'antwork-docs-lang'

function readPreferred(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY)
  } catch {
    // error-reporting: log-only — blocked storage (private mode, sandbox) only
    // means the reader's language choice is not remembered.
    return null
  }
}

export function CodeTabs({ samples }: { samples: CodeSample[] }) {
  // Starts on the first tab and switches after mount: the server cannot see
  // sessionStorage, and reading it during render would mismatch hydration.
  const [active, setActive] = useState(0)
  useEffect(() => {
    const preferred = readPreferred()
    const i = samples.findIndex((s) => s.label === preferred)
    if (i > 0) setActive(i)
  }, [samples])
  const current = samples[active] ?? samples[0]

  const choose = (i: number) => {
    setActive(i)
    try {
      window.sessionStorage.setItem(STORAGE_KEY, samples[i].label)
    } catch {
      // error-reporting: log-only — a blocked sessionStorage only means the
      // choice is not remembered.
    }
  }

  return (
    <div className="w-full rounded-[6px] overflow-hidden bg-[#171614]" data-md-code={current.code}>
      <div className="flex items-center gap-[18px] px-3.5 border-b border-white/[0.12]" role="tablist">
        {samples.map((s, i) => (
          <button
            key={s.label}
            type="button"
            role="tab"
            aria-selected={i === active}
            onClick={() => choose(i)}
            className={cn(
              'py-[11px] -mb-px border-b-2 font-mono text-[12px] transition-colors',
              i === active
                ? 'border-flame text-white'
                : 'border-transparent text-[#8C857D] hover:text-[#E8E4DC]'
            )}
          >
            {s.label}
          </button>
        ))}
        <span className="flex-1" />
        <DocsCopy value={current.code} />
      </div>
      <pre className="px-[18px] py-4 overflow-x-auto font-mono text-[13px] leading-[21px] text-[#E8E4DC]">
        <code>{current.code}</code>
      </pre>
    </div>
  )
}
