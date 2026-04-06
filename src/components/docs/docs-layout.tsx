'use client'

import { useState } from 'react'
import { DocsSidebar, navSections } from './docs-sidebar'
import { Menu, ChevronRight, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePathname } from '@/i18n/routing'

function useCurrentPageLabel(pathname: string) {
  for (const section of navSections) {
    for (const item of section.items) {
      if (item.href === '/docs') {
        if (pathname === '/docs' || pathname === '/docs/') return item.label
      } else if (pathname?.startsWith(item.href)) {
        return item.label
      }
    }
  }
  return 'docs'
}

export function DocsLayout({ children }: { children: React.ReactNode }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const pathname = usePathname()
  const currentPage = useCurrentPageLabel(pathname)

  return (
    <div className="flex min-h-screen bg-[#0A0A0A] pt-[65px]">
      {/* Desktop sidebar */}
      <div className="hidden md:block">
        <DocsSidebar />
      </div>

      {/* Mobile nav overlay */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Mobile nav drawer */}
      <div
        className={cn(
          'fixed top-[65px] left-0 bottom-0 z-50 w-[280px] bg-[#0A0A0A] border-r border-[#1a1a1a] transform transition-transform duration-200 ease-out md:hidden overflow-y-auto docs-scrollbar',
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1a1a1a]">
          <span className="font-jetbrains text-[11px] font-semibold text-[#4B5563] tracking-wider uppercase">navigation</span>
          <button
            onClick={() => setMobileNavOpen(false)}
            className="p-1 hover:bg-[#1a1a1a] transition-colors"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4 text-[#6B7280]" />
          </button>
        </div>
        <DocsSidebar onNavigate={() => setMobileNavOpen(false)} />
      </div>

      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile sticky nav bar */}
        <div className="sticky top-[65px] z-30 md:hidden bg-[#0A0A0A]/95 backdrop-blur-sm border-b border-[#1a1a1a]">
          <button
            onClick={() => setMobileNavOpen(true)}
            className="flex items-center gap-2 w-full px-4 py-2.5 text-left active:bg-[#1a1a1a] transition-colors"
          >
            <Menu className="w-4 h-4 text-[#6B7280] flex-shrink-0" />
            <span className="font-jetbrains text-[11px] text-[#9CA3AF] truncate">{currentPage}</span>
            <ChevronRight className="w-3 h-3 text-[#4B5563] flex-shrink-0 ml-auto" />
          </button>
        </div>

        <div className="flex-1 flex justify-center">
          {children}
        </div>
      </div>
    </div>
  )
}
