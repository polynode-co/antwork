import React from 'react'
import { REPOSITORY_URL } from '@/lib/repository'
import { GitHubStarButton } from '@/components/open-source/github-star-button'
import { TrackedRepoLink } from '@/components/open-source/tracked-repo-link'
import { CopyCommandChip } from './copy-commands'

export interface OpenSourceCopy {
  facts: { title: string; body: string }[]
  copy: string
  copied: string
  guideLink: string
  github: { star: string; starOnGitHub: string; aria: string }
}

/**
 * The body of the landing's Open source section (antwork.pen "Alt D · Lean",
 * `D34g0`): three facts side by side, then the clone command, the star
 * button and the self-hosting guide. The heading comes from the landing's
 * `Section`. A server component; the chip, the button and the link are
 * client islands that count their clicks.
 */
export function OpenSourceBody({ copy, stars }: { copy: OpenSourceCopy; stars: number | null }) {
  return (
    <div className="flex flex-col items-center gap-7">
      <ul className="flex w-full max-w-[750px] flex-col py-2 md:flex-row">
        {copy.facts.map((f, i) => (
          <li
            key={f.title}
            className={
              'flex flex-1 flex-col items-center gap-1.5 px-6 text-center ' +
              (i > 0 ? 'mt-5 border-t border-[#E5E2DC] pt-5 md:mt-0 md:border-l md:border-t-0 md:pt-0' : '')
            }
          >
            <h3 className="text-[15px] font-semibold text-ink">{f.title}</h3>
            <p className="text-[14px] leading-[1.5] text-ink-soft">{f.body}</p>
          </li>
        ))}
      </ul>
      <div className="flex w-full flex-wrap items-center justify-center gap-x-5 gap-y-4">
        <CopyCommandChip
          command={`git clone ${REPOSITORY_URL}`}
          shown={`git clone ${REPOSITORY_URL.replace('https://', '')}`}
          label={copy.copy} copiedLabel={copy.copied} />
        <GitHubStarButton stars={stars} location="landing_repo_card" labels={copy.github} tone="dark" />
        <TrackedRepoLink
          href="/docs/self-hosting"
          internal
          location="landing_guide_link"
          target="guide"
          className="text-[15px] font-semibold text-ink hover:text-flame"
        >
          {copy.guideLink}
        </TrackedRepoLink>
      </div>
    </div>
  )
}
