import React from 'react'
import { LOCAL } from './local-businesses-content'
import { VerticalPage, type VerticalContent } from './vertical-page'

/** Google on its own, then Instagram and Facebook together. */
const CONTENT: VerticalContent = {
  ...LOCAL,
  spotlights: [
    { ...LOCAL.google, items: [0] },
    { ...LOCAL.social, items: [1, 2] },
  ],
  links: [
    { href: '/socials/google-business-profile', label: 'Google Business Profile' },
    { href: '/socials/instagram', label: 'Instagram' },
    { href: '/socials/facebook', label: 'Facebook' },
  ],
}

/** `/for/local-businesses` (#2726): the shared vertical page with `LOCAL`'s copy. */
export function LocalBusinessesPage({ locale, vars }: { locale: string; vars: Record<string, string | number> }) {
  return <VerticalPage content={CONTENT} locale={locale} vars={vars} />
}
