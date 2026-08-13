'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'

interface CopyConfirmationCodeProps {
  code: string
}

export function CopyConfirmationCode({ code }: CopyConfirmationCodeProps) {
  const tToasts = useTranslations('toasts.common')
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      toast.success('Confirmation code copied to clipboard')
      setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      // error-reporting: log-only — clipboard access is permission-gated and
      // the code is visible on screen to copy by hand.
      console.error('Failed to copy:', error)
      toast.error(tToasts('failedCopyCode'))
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy confirmation code"
      className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-8 h-8 text-[#777777] hover:text-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors"
    >
      {copied ? (
        <Check className="h-4 w-4 text-[#16A34A]" />
      ) : (
        <Copy className="h-4 w-4" />
      )}
    </button>
  )
}


