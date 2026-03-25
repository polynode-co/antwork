'use client'

import { Link } from '@/i18n/routing'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function AuthenticationPage() {
  const t = useTranslations('docs.authentication')
  const tNav = useTranslations('docs.nav')

  const toc = [
    { id: 'creating-an-api-key', label: t('toc.creatingAnApiKey') },
    { id: 'using-your-key', label: t('toc.usingYourKey') },
    { id: 'key-format', label: t('toc.keyFormat') },
  ]

  return (
    <DocsPage toc={toc}>
      <div className="space-y-10">
        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">{t('title')}</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            {t('subtitle')}
          </p>
        </div>

        <div className="space-y-3" id="creating-an-api-key">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('creatingAnApiKey.heading')}</h2>
          <ol className="space-y-2 font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed list-none">
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">1.</span> {t('creatingAnApiKey.step1')}</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">2.</span> {t('creatingAnApiKey.step2')}</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">3.</span> {t('creatingAnApiKey.step3')}</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">4.</span> {t('creatingAnApiKey.step4')}</li>
          </ol>
        </div>

        <div className="space-y-3" id="using-your-key">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('usingYourKey.heading')}</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            {t('usingYourKey.content')}
          </p>
          <CodeBlock title="http header" code={`X-API-Key: ak_your_key_here`} />
          <CodeBlock title="environment variable" code={`export ANTWORK_API_KEY=ak_your_key_here`} />
        </div>

        <div className="space-y-3" id="key-format">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('keyFormat.heading')}</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            {t('keyFormat.content')}
          </p>
        </div>

        <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
          </Link>
          <Link href="/docs/mcp/claude-code" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
