'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { openSourceAnalytics, type GitHubLinkLocation } from '@/lib/analytics'

/**
 * A link to the public repository (or, with `internal`, the self-hosting
 * guide) that counts its clicks as `github_link_clicked` with its `location`.
 * A client island so server-rendered sections (footer, landing, pricing) can
 * carry it without becoming client components.
 */
export function TrackedRepoLink({
  href,
  location,
  target = 'repo',
  internal = false,
  className,
  ariaLabel,
  children,
}: {
  href: string
  location: GitHubLinkLocation
  target?: 'repo' | 'guide'
  internal?: boolean
  className?: string
  ariaLabel?: string
  children: React.ReactNode
}) {
  const onClick = () => openSourceAnalytics.githubLinkClicked(location, target)
  if (internal) {
    return (
      <Link href={href as never} onClick={onClick} className={className} aria-label={ariaLabel}>
        {children}
      </Link>
    )
  }
  return (
    <a href={href} target="_blank" rel="noopener" onClick={onClick} className={className} aria-label={ariaLabel}>
      {children}
    </a>
  )
}
