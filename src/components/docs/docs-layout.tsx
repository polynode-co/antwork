import { DocsSidebar } from './docs-sidebar'

export function DocsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-[#0A0A0A] pt-[65px]">
      <DocsSidebar />
      <div className="flex-1 flex justify-center">
        {children}
      </div>
    </div>
  )
}
