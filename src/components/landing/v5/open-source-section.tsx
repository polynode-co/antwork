import React from 'react'
import Image from 'next/image'
import { ArrowRight, ArrowUpRight, Cloud, FileSearch, Scale, Server } from 'lucide-react'
import { REPOSITORY_URL } from '@/lib/repository'
import { GitHubMark } from '@/components/open-source/github-mark'
import { GitHubStarButton } from '@/components/open-source/github-star-button'
import { TrackedRepoLink } from '@/components/open-source/tracked-repo-link'
import { CopyCommands } from './copy-commands'

/** What the terminal shows and copies (decision 4 on "OS · Decisions"). */
const COMMANDS = [`git clone ${REPOSITORY_URL}`, 'cd antwork', 'docker compose --profile emulators up']

const REPO_PATH = REPOSITORY_URL.replace('https://github.com/', '')

const POINT_ICONS = { read: FileSearch, run: Server, cloud: Cloud } as const

export interface OpenSourceCopy {
  points: { icon: keyof typeof POINT_ICONS; title: string; body: string }[]
  repoDescription: string
  terminalCaption: string
  terminalCaptionShort: string
  copy: string
  copied: string
  guideLink: string
  codeLink: string
  github: { star: string; starOnGitHub: string; aria: string }
}

/**
 * The body of the landing's Open source section (antwork.pen "OS 3 ·
 * Landing", `FDvTp` desktop, `wBSt1` phone): three points beside the
 * repository card and the self-host terminal. The heading comes from the
 * landing's `Section`. A server component; the star button, the links and
 * the Copy button are client islands that count their clicks.
 */
export function OpenSourceBody({ copy, stars }: { copy: OpenSourceCopy; stars: number | null }) {
  return (
    <div className="grid gap-10 lg:grid-cols-[488fr_560fr] lg:gap-[72px]">
      <div className="flex flex-col">
        {/* Decorative: the points beside it say what it shows. */}
        <Image
          src="/landing/open-source/open-code.svg"
          alt=""
          width={488}
          height={210}
          unoptimized
          className="mb-2.5 hidden h-auto w-full lg:block"
        />
        {copy.points.map((p) => {
          const Icon = POINT_ICONS[p.icon]
          return (
            <div key={p.icon} className="flex gap-5 border-t border-[#E5E2DC] py-6">
              <Icon className="h-[26px] w-[26px] shrink-0 text-ink" strokeWidth={1.6} aria-hidden />
              <div className="flex flex-col gap-1.5 text-left">
                <h3 className="text-[17px] font-semibold leading-[1.35] text-ink">{p.title}</h3>
                <p className="text-[15px] leading-[1.5] text-ink-soft">{p.body}</p>
              </div>
            </div>
          )
        })}
      </div>

      <div className="flex min-w-0 flex-col gap-5 lg:pt-[58px]">
        {/* The repository, as GitHub shows it. */}
        <div className="flex flex-col gap-3.5 border-[1.5px] border-ink bg-white p-5 text-left shadow-[4px_4px_0_0_#1A1A1A] md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3">
            <TrackedRepoLink
              href={REPOSITORY_URL}
              location="landing_repo_card"
              className="flex min-w-0 items-center gap-2.5 font-mono text-[13.5px] font-semibold text-ink hover:text-flame md:text-[15px]"
            >
              <GitHubMark className="h-[18px] w-[18px] shrink-0" />
              <span className="md:hidden">{REPO_PATH}</span>
              <span className="hidden md:inline">{REPO_PATH.replace('/', ' / ')}</span>
            </TrackedRepoLink>
            <GitHubStarButton stars={stars} location="landing_repo_card" labels={copy.github} />
          </div>
          <p className="text-[14.5px] leading-[1.5] text-ink-soft">{copy.repoDescription}</p>
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1.5 font-mono text-[11.5px] tracking-[0.5px] text-ink-soft">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 rounded-full bg-[#3178C6]" />
              TypeScript
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 rounded-full bg-[#3572A5]" />
              Python
            </span>
            <span className="flex items-center gap-1.5">
              <Scale className="h-3 w-3" aria-hidden />
              AGPL-3.0
            </span>
          </div>
        </div>

        {/* The commands that start it locally, against the emulators. */}
        <div className="flex flex-col gap-2 bg-[#1C1B19] px-[18px] pb-[22px] pt-[18px] text-left md:px-[22px]">
          <div className="flex items-center justify-between gap-3 pb-2">
            <span className="font-mono text-[10.5px] uppercase tracking-[1.2px] text-[#8C857D]">
              <span className="md:hidden">{copy.terminalCaptionShort}</span>
              <span className="hidden md:inline">{copy.terminalCaption}</span>
            </span>
            <CopyCommands commands={COMMANDS} label={copy.copy} copiedLabel={copy.copied} />
          </div>
          <pre className="overflow-x-auto font-mono text-[12px] leading-[1.5] text-[#EDEAE4] md:text-[13.5px]">
            {COMMANDS.map((c) => (
              <span key={c} className="flex gap-2.5">
                <span aria-hidden className="select-none text-flame">$</span>
                <code>{c}</code>
              </span>
            ))}
          </pre>
        </div>

        <div className="flex flex-col gap-3 pt-1.5 sm:flex-row sm:items-center sm:gap-7">
          <TrackedRepoLink
            href="/docs/self-hosting"
            internal
            location="landing_guide_link"
            target="guide"
            className="inline-flex w-fit items-center gap-1 text-[14px] font-semibold text-ink hover:text-flame"
          >
            {copy.guideLink}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </TrackedRepoLink>
          <TrackedRepoLink
            href={REPOSITORY_URL}
            location="landing_code_link"
            className="inline-flex w-fit items-center gap-1 text-[14px] font-semibold text-ink hover:text-flame"
          >
            {copy.codeLink}
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </TrackedRepoLink>
        </div>
      </div>
    </div>
  )
}
