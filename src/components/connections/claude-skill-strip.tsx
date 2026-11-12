'use client'

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Download } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { flatButtonClass } from '@/components/ui/flat-button'
import { activation } from '@/lib/analytics'
import { ANTWORK_CLAUDE_AI_SKILL_URL } from '@/lib/mcp-setup-prompt'

/**
 * The next thing to add once Claude is connected: the antwork skill. One ruled
 * line under Your AI (antwork.pen a9ILvN).
 *
 * The connector alone covers single posts. The skill adds the multi-step
 * workflows (calendar, campaigns, analytics reports, the audit) and is the
 * only part of antwork-skills that reaches claude.ai: the Claude Code plugin cannot. Until
 * this strip, the only path to it was a GitHub README and /docs/skills.
 *
 * Shown only to a workspace whose connected clients include Claude, because
 * that is the one client the ZIP installs into. A ChatGPT or Cursor user
 * would be offered a file they have nowhere to put.
 */
export function ClaudeSkillStrip() {
  const t = useTranslations('connections.claudeSkill')

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 rounded-[6px] border border-rule bg-white px-4 py-3">
      <div className="flex flex-1 min-w-0 items-start sm:items-center gap-2.5">
        <Image src="/claude-logo.png" alt="" width={18} height={18} className="h-[18px] w-[18px] shrink-0 object-contain" unoptimized />
        <p className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">
          <span className="font-semibold text-ink">{t('title')}</span> {t('body')}
        </p>
      </div>
      <div className="flex items-center gap-3 shrink-0 pl-7 sm:pl-0">
        <Link
          href="/docs/skills#install"
          target="_blank"
          rel="noopener noreferrer"
          className="font-sans text-[12.5px] text-ink-soft hover:text-ink"
        >
          {t('howTo')}
        </Link>
        <a
          href={ANTWORK_CLAUDE_AI_SKILL_URL}
          onClick={() => activation.claudeSkillDownloaded('connections')}
          className={flatButtonClass('neutral', 'xs')}
        >
          <Download className="w-3 h-3 shrink-0" />
          {t('download')}
        </a>
      </div>
    </div>
  )
}
