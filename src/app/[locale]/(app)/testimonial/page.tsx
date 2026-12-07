'use client'

import { Suspense } from 'react'
import { TestimonialForm } from '@/components/testimonial/testimonial-form'

/**
 * Signed in only, by living in the `(app)` group: `AuthGuard` wraps the whole
 * group, and `/testimonial` is listed as auth-only in `auth-utils.ts` so the
 * payment guard does not bounce someone whose paid accounts lapsed.
 *
 * No workspace chrome. The page is reached from a link in an email, not from
 * the sidebar, and it is a single form with one thing to do on it.
 */
export default function TestimonialPage() {
  // The form reads `?from=` (`useSearchParams`), which needs a Suspense boundary to prerender.
  return (
    <Suspense>
      <TestimonialForm />
    </Suspense>
  )
}
