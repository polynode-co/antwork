import { DocsToc, TocItem } from './docs-toc'

interface DocsPageProps {
  toc?: TocItem[]
  children: React.ReactNode
}

export function DocsPage({ toc, children }: DocsPageProps) {
  return (
    <>
      <main className="flex-1 min-w-0 px-4 sm:px-8 md:px-16 py-8 md:py-12 max-w-5xl mx-auto">
        {children}
      </main>
      {toc && toc.length > 0 && <DocsToc items={toc} />}
    </>
  )
}
