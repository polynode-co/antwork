'use client'

import React from 'react'
import { useTranslations } from 'next-intl'

const link = (href: string) =>
  function TermsLink(chunks: React.ReactNode) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
        {chunks}
      </a>
    )
  }
const termsLink = link('https://www.youtube.com/t/terms')
const guidelinesLink = link('https://www.youtube.com/howyoutubeworks/policies/community-guidelines/')

/** What an approval confirms, beside the button that gives it. */
export function TermsLine() {
  const t = useTranslations('youtubeReview')
  return (
    <p className="font-sans text-[12.5px] leading-[1.5] text-ink-muted">
      {t.rich('terms', { terms: (chunks) => termsLink(chunks), guidelines: (chunks) => guidelinesLink(chunks) })}
    </p>
  )
}
