import { FIRST_PAINT_HINT_SOURCE } from '@/lib/first-paint-hint'

// The step reads its AI client and networks from the URL. Rendered per request
// they are in the HTML; prerendered, the page could only be its loader (#358).
export const dynamic = 'force-dynamic'

export default function FirstAccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* Raw and before the step, so it has run when the step is painted. */}
      <script dangerouslySetInnerHTML={{ __html: FIRST_PAINT_HINT_SOURCE }} />
      {children}
    </>
  )
}
