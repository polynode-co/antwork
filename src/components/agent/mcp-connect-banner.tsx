'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { X, Terminal, MonitorSmartphone, Code2 } from 'lucide-react'

const DISMISS_KEY = 'antwork_mcp_banner_dismissed'

const clients = [
  {
    name: 'Claude Code',
    desc: 'terminal',
    href: '/docs/mcp/claude-code',
    icon: Terminal,
  },
  {
    name: 'Claude Desktop',
    desc: 'app',
    href: '/docs/mcp/claude-desktop',
    icon: MonitorSmartphone,
  },
  {
    name: 'Cursor',
    desc: 'ide',
    href: '/docs/mcp/cursor',
    icon: Code2,
  },
]

export function McpConnectBanner() {
  const [dismissed, setDismissed] = useState(true) // start hidden to avoid flash

  useEffect(() => {
    setDismissed(localStorage.getItem(DISMISS_KEY) === 'true')
  }, [])

  const handleDismiss = () => {
    setDismissed(true)
    localStorage.setItem(DISMISS_KEY, 'true')
  }

  if (dismissed) return null

  return (
    <div className="border-b border-[#1a1a1a] bg-[#0F0F0F] px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <p className="font-jetbrains text-[11px] font-semibold text-[#FAFAFA] mb-1">
            {'// connect your ai agent'}
          </p>
          <p className="font-jetbrains text-[10px] text-[#4B5563] mb-3">
            use claude, cursor, or any mcp client for the best experience. this chat uses gemini flash as a quick start.
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            {clients.map((client) => (
              <Link
                key={client.name}
                href={client.href}
                className="flex items-center gap-2 px-3 py-1.5 border border-[#2a2a2a] hover:border-[#3a3a3a] hover:bg-[#1a1a1a] transition-colors group"
              >
                <client.icon className="w-3 h-3 text-[#4B5563] group-hover:text-palette-orange transition-colors" />
                <span className="font-jetbrains text-[10px] font-medium text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">
                  {client.name}
                </span>
                <span className="font-jetbrains text-[9px] text-[#333]">
                  {client.desc}
                </span>
              </Link>
            ))}
          </div>
        </div>
        <button
          onClick={handleDismiss}
          className="p-1 text-[#333] hover:text-[#4B5563] transition-colors flex-shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}
