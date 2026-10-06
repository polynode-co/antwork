'use client'

import { useTranslations } from 'next-intl'
import { Download } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { activation } from '@/lib/analytics'
import { ANTWORK_CLAUDE_AI_SKILL_URL } from '@/lib/mcp-setup-prompt'

/**
 * The next thing to add once Claude is connected: the antwork skill.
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
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6 px-5 sm:px-[22px] py-4 bg-band border-t-[1.5px] border-ink">
      <div className="flex flex-col gap-[3px] min-w-0">
        <p className="font-sans text-[14px] font-semibold text-ink">{t('title')}</p>
        <p className="font-sans text-[12px] text-ink-muted">
          {t('body')}{' '}
          <Link
            href="/docs/skills#install"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-ink"
          >
            {t('howTo')}
          </Link>
        </p>
      </div>
      <a
        href={ANTWORK_CLAUDE_AI_SKILL_URL}
        onClick={() => activation.claudeSkillDownloaded('connections')}
        className={raisedButtonClass('neutral', 'md', 'shrink-0')}
      >
        <Download className="w-[15px] h-[15px] shrink-0" />
        {t('download')}
      </a>
    </div>
  )
}
