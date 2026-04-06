'use client'

import React, { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'

export default function HowItWorks() {
  const t = useTranslations('landing.terminal.howItWorks')

  const linkClass = 'text-palette-orange hover:underline'

  const steps: { num: string; title: string; desc: ReactNode }[] = [
    {
      num: '[1]',
      title: t('step1Title'),
      desc: t.rich('step1Desc', {
        signup: (chunks) => <Link href="/login" className={linkClass}>{chunks}</Link>,
      }),
    },
    { num: '[2]', title: t('step2Title'), desc: t('step2Desc') },
    {
      num: '[3]',
      title: t('step3Title'),
      desc: t.rich('step3Desc', {
        claude: (chunks) => <Link href="/docs/mcp/claude-desktop" className={linkClass}>{chunks}</Link>,
        chatgpt: (chunks) => <Link href="/docs/mcp/chatgpt" className={linkClass}>{chunks}</Link>,
        cursor: (chunks) => <Link href="/docs/mcp/cursor" className={linkClass}>{chunks}</Link>,
        vscode: (chunks) => <Link href="/docs/mcp/vscode" className={linkClass}>{chunks}</Link>,
        openclaw: (chunks) => <Link href="/docs/mcp/openclaw" className={linkClass}>{chunks}</Link>,
      }),
    },
    { num: '[4]', title: t('step4Title'), desc: t('step4Desc') },
  ]

  return (
    <section className="flex flex-col items-center px-6 md:px-[120px] py-20 gap-12 border-t border-[#1a1a1a]">
      <span className="font-jetbrains text-sm text-palette-orange tracking-wider lowercase">{t('label')}</span>
      <h2 className="font-jetbrains text-2xl md:text-4xl font-bold text-[#FAFAFA] lowercase text-center">
        {t('title')}
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 md:gap-8 w-full max-w-[1200px]">
        {steps.map((step) => (
          <div key={step.num} className="flex flex-col gap-4 p-8 border border-[#2a2a2a]">
            <span className="font-jetbrains text-sm font-bold text-palette-orange">{step.num}</span>
            <h3 className="font-jetbrains text-lg font-bold text-[#FAFAFA] lowercase">{step.title}</h3>
            <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed lowercase">{step.desc}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
