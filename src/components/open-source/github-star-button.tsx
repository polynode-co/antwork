'use client'

import React from 'react'
import { Star } from 'lucide-react'
import { REPOSITORY_URL } from '@/lib/repository'
import { formatStars } from '@/lib/github-stars'
import { cn } from '@/lib/utils'
import type { GitHubLinkLocation } from '@/lib/analytics'
import { GitHubMark } from './github-mark'
import { TrackedRepoLink } from './tracked-repo-link'

/**
 * The GitHub button (antwork.pen "GitHub Star Button", `rtUgH`): the mark and
 * a label, then the star count in its own cell once the repository has one
 * worth showing (`shownStars`, `src/lib/github-stars.ts`). Without a count it
 * reads "Star on GitHub".
 *
 * `compact` is the phone header's: the mark alone, plus the count when shown.
 * `labelFromXl` keeps the label off below 1280px, where the desktop header
 * has no room for it. `tone="dark"` is the landing Open source section's
 * filled button, led by a star instead of the mark.
 */
export function GitHubStarButton({
  stars,
  location,
  labels,
  compact = false,
  labelFromXl = false,
  tone = 'light',
  className,
}: {
  stars: number | null
  location: GitHubLinkLocation
  labels: { star: string; starOnGitHub: string; aria: string }
  compact?: boolean
  labelFromXl?: boolean
  tone?: 'light' | 'dark'
  className?: string
}) {
  const hasCount = stars !== null
  if (tone === 'dark') {
    return (
      <TrackedRepoLink
        href={REPOSITORY_URL}
        location={location}
        ariaLabel={hasCount ? `${labels.aria} (${stars})` : labels.aria}
        className={cn(
          'inline-flex shrink-0 items-center gap-2 rounded-[6px] bg-ink px-[18px] py-3 text-white transition-colors hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-flame focus-visible:ring-offset-2',
          className
        )}
      >
        <Star className="h-[14px] w-[14px] shrink-0 fill-current" aria-hidden />
        <span className="whitespace-nowrap text-[14px] font-semibold leading-[1.3]">{labels.starOnGitHub}</span>
        {hasCount && (
          <span className="border-l border-white/25 pl-2 font-mono text-[12.5px] font-medium leading-none">{formatStars(stars)}</span>
        )}
      </TrackedRepoLink>
    )
  }
  return (
    <TrackedRepoLink
      href={REPOSITORY_URL}
      location={location}
      ariaLabel={hasCount ? `${labels.aria} (${stars})` : labels.aria}
      className={cn(
        'group inline-flex shrink-0 items-stretch rounded-[4px] border border-[#D8D3C9] bg-[#FFFEF9] text-ink transition-colors hover:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-flame focus-visible:ring-offset-2',
        compact ? 'h-9' : 'h-[34px]',
        className
      )}
    >
      <span className={cn('flex items-center gap-[7px]', compact ? 'px-[9px]' : labelFromXl ? 'px-[9px] xl:px-3' : 'px-3')}>
        <GitHubMark className="h-[15px] w-[15px] shrink-0" />
        {!compact && (
          <span className={cn('whitespace-nowrap text-[13.5px] font-semibold leading-none', labelFromXl && 'hidden xl:inline')}>
            {hasCount ? labels.star : labels.starOnGitHub}
          </span>
        )}
      </span>
      {hasCount && (
        <span className="flex items-center gap-[5px] border-l border-[#D8D3C9] px-[11px] group-hover:border-ink">
          <Star className="h-[13px] w-[13px] text-flame" aria-hidden />
          <span className="font-mono text-[12.5px] font-medium leading-none">{formatStars(stars)}</span>
        </span>
      )}
    </TrackedRepoLink>
  )
}
