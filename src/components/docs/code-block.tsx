'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

interface CodeBlockProps {
  title?: string
  code: string
  children?: React.ReactNode
}

export function CodeBlock({ title, code, children }: CodeBlockProps) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="border border-[#2a2a2a] bg-[#0F0F0F] my-4">
      {title && (
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1a1a1a]">
          <span className="font-jetbrains text-[11px] text-[#6B7280]">{title}</span>
          <button
            onClick={handleCopy}
            className="font-jetbrains text-[11px] text-[#4B5563] hover:text-[#9CA3AF] transition-colors flex items-center gap-1"
          >
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copied ? 'copied' : 'copy'}
          </button>
        </div>
      )}
      <div className="px-5 py-4 overflow-x-auto">
        {children || (
          <pre className="font-jetbrains text-[13px] text-[#FAFAFA] leading-relaxed whitespace-pre">
            {code}
          </pre>
        )}
      </div>
    </div>
  )
}
