'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Copy-to-clipboard, in the two shapes the docs need: the quiet label in a
 * code block's band header, and the bare icon inside the ink URL pill.
 *
 * `navigator.clipboard` is undefined on insecure origins and can reject when
 * the document is not focused, so the failure path leaves the button alone
 * rather than claiming a copy that did not happen.
 */
export function CopyButton({
  value,
  label,
  copiedLabel,
  iconOnly = false,
  className,
}: {
  value: string
  label: string
  copiedLabel: string
  iconOnly?: boolean
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
  }, [])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      // error-reporting: log-only — a blocked clipboard is the browser's
      // decision, not a defect. The text stays selectable either way.
      return
    }
    setCopied(true)
    if (timeoutRef.current) clearTimeout(timeoutRef.current)
    timeoutRef.current = setTimeout(() => setCopied(false), 1600)
  }

  const Icon = copied ? Check : Copy

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? copiedLabel : label}
      className={cn(
        'shrink-0 inline-flex items-center gap-[6px] transition-colors',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40 rounded-[3px]',
        className
      )}
    >
      <Icon
        aria-hidden="true"
        className={cn('w-3 h-3', copied && 'text-flame')}
        strokeWidth={2}
      />
      {!iconOnly && (
        <span className="font-sans text-[11.5px] font-semibold">
          {copied ? copiedLabel : label}
        </span>
      )}
    </button>
  )
}
