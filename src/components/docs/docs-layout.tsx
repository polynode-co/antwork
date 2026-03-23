'use client'

import { useState } from 'react'
import { DocsSidebar } from './docs-sidebar'
import { Menu, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export function DocsLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="flex min-h-screen bg-[#0A0A0A] pt-[65px]">
      {/* Mobile sidebar toggle */}
      <button
        className="fixed top-[75px] left-4 z-40 md:hidden p-2 bg-[#0F0F0F] border border-[#2a2a2a] hover:bg-[#1a1a1a] transition-colors"
        onClick={() => setSidebarOpen(!sidebarOpen)}
        aria-label="Toggle docs sidebar"
      >
        <div className="relative w-5 h-5">
          <Menu
            className={cn(
              "w-5 h-5 text-[#FAFAFA] absolute inset-0 transition-all duration-200",
              sidebarOpen ? "opacity-0 rotate-90" : "opacity-100 rotate-0"
            )}
          />
          <X
            className={cn(
              "w-5 h-5 text-[#FAFAFA] absolute inset-0 transition-all duration-200",
              sidebarOpen ? "opacity-100 rotate-0" : "opacity-0 -rotate-90"
            )}
          />
        </div>
      </button>

      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div
        className={cn(
          "fixed md:relative z-30 h-[calc(100vh-65px)] transition-transform duration-200 md:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <DocsSidebar onNavigate={() => setSidebarOpen(false)} />
      </div>

      <div className="flex-1 min-w-0 overflow-x-hidden flex justify-center">
        {children}
      </div>
    </div>
  )
}
