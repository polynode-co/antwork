'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'

const toolKeys = [
  { name: 'create_post', key: 'createPost' },
  { name: 'get_performance', key: 'getPerformance' },
  { name: 'list_social_accounts', key: 'listSocialAccounts' },
  { name: 'schedule_post', key: 'schedulePost' },
  { name: 'get_optimal_posting_times', key: 'getOptimalTimes' },
  { name: 'get_workspace_context', key: 'getWorkspaceContext' },
]

export default function McpToolsGrid() {
  const t = useTranslations('landing.terminal.tools')

  return (
    <section className="flex flex-col px-6 md:px-[120px] py-20 gap-12 bg-[#0F0F0F] border-t border-[#1a1a1a]">
      <span className="font-jetbrains text-sm text-palette-orange tracking-wider lowercase">{t('label')}</span>
      <h2 className="font-jetbrains text-2xl md:text-4xl font-bold text-[#FAFAFA] lowercase">{t('title')}</h2>
      <p className="font-ibm-plex text-lg text-[#6B7280] leading-relaxed lowercase max-w-[800px]">
        {t('subtitle')}{' '}
        <Link href="/docs/api/posts" className="text-palette-orange hover:text-palette-orange/80 transition-colors underline underline-offset-2">
          {t('viewAllTools')}
        </Link>
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full">
        {toolKeys.map((tool) => (
          <div key={tool.name} className="flex flex-col gap-2 p-6 border border-[#2a2a2a]">
            <span className="font-jetbrains text-[15px] font-bold text-palette-orange lowercase">{tool.name}</span>
            <p className="font-ibm-plex text-sm text-[#6B7280] leading-relaxed lowercase">{t(tool.key)}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
