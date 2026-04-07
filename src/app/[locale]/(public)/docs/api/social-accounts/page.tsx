'use client'

import { Link } from '@/i18n/routing'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function SocialAccountsApiPage() {
  const t = useTranslations('docs.api.socialAccounts')
  const tNav = useTranslations('docs.nav')
  const tSidebar = useTranslations('docs.sidebar')
  const tCommon = useTranslations('docs.common')

  const tools = [
    {
      name: 'get_platform_limits',
      desc: t('getPlatformLimits.desc'),
      example: { prompt: t('getPlatformLimits.prompt'), tool: 'antwork.get_platform_limits', result: t('getPlatformLimits.result'), info: t('getPlatformLimits.info') },
      params: [],
    },
    {
      name: 'list_social_accounts',
      desc: t('listSocialAccounts.desc'),
      example: { prompt: t('listSocialAccounts.prompt'), tool: 'antwork.list_social_accounts', result: t('listSocialAccounts.result'), info: t('listSocialAccounts.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('listSocialAccounts.paramWorkspaceId') },
      ],
    },
    {
      name: 'get_connection_urls',
      desc: t('getConnectionUrls.desc'),
      example: { prompt: t('getConnectionUrls.prompt'), tool: 'antwork.get_connection_urls', result: t('getConnectionUrls.result'), info: t('getConnectionUrls.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('getConnectionUrls.paramWorkspaceId') },
      ],
    },
    {
      name: 'fetch_platform_posts',
      desc: t('fetchPlatformPosts.desc'),
      example: { prompt: t('fetchPlatformPosts.prompt'), tool: 'antwork.fetch_platform_posts', result: t('fetchPlatformPosts.result'), info: t('fetchPlatformPosts.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('fetchPlatformPosts.paramWorkspaceId') },
        { name: 'platform', type: 'string', required: false, desc: t('fetchPlatformPosts.paramPlatform') },
        { name: 'social_account_id', type: 'string', required: false, desc: t('fetchPlatformPosts.paramSocialAccountId') },
        { name: 'max_posts', type: 'number', required: false, desc: t('fetchPlatformPosts.paramMaxPosts') },
      ],
    },
  ]

  return (
    <DocsPage toc={[
      ...tools.map((t) => ({ id: t.name, label: t.name })),
      { id: 'platforms', label: 'supported platforms' },
    ]}>
      <div className="space-y-10">
        <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
          <span className="text-[#4B5563]">{tSidebar('apiReference')}</span>
          <span className="text-[#4B5563]">/</span>
          <span className="text-[#9CA3AF]">{t('title')}</span>
        </div>

        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">{t('title')}</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
            {t('subtitle')}
          </p>
        </div>

        {tools.map((tool) => (
          <div key={tool.name} id={tool.name} className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-4">
            <div className="space-y-2">
              <h3 className="font-jetbrains text-base font-bold text-palette-orange lowercase">{tool.name}</h3>
              <p className="font-ibm-plex text-xs text-[#6B7280] leading-relaxed">{tool.desc}</p>
            </div>

            <div className="border border-[#1a1a1a] bg-[#0A0A0A] p-3 overflow-x-auto">
              <pre className="font-jetbrains text-[11px] leading-relaxed">
                <span className="text-[#FAFAFA]">&gt; {tool.example.prompt}</span>{'\n'}
                <span className="text-[#6B7280]">{'  using '}</span><span className="text-palette-orange">{tool.example.tool}</span>{'\n\n'}
                <span className="text-[#6B7280]">{'  ['}</span><span className="text-palette-orange">done</span><span className="text-[#6B7280]">{'] '}{tool.example.result}</span>{'\n'}
                <span className="text-[#6B7280]">{'  ['}</span><span className="text-[#06B6D4]">info</span><span className="text-[#6B7280]">{'] '}{tool.example.info}</span>
              </pre>
            </div>

            <div className="space-y-1">
              <span className="font-jetbrains text-[11px] font-semibold text-[#4B5563] tracking-wider uppercase">{tCommon('parameters')}</span>
              <div className="space-y-0">
                {tool.params.map((param) => (
                  <div key={param.name} className="py-2 border-b border-[#1a1a1a] last:border-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-jetbrains text-xs font-medium text-[#FAFAFA]">{param.name}</span>
                      <span className="font-jetbrains text-xs text-[#06B6D4]">{param.type}</span>
                      <span className={`font-jetbrains text-[10px] ${param.required ? 'text-palette-orange' : 'text-[#4B5563]'}`}>
                        {param.required ? tCommon('required') : tCommon('optional')}
                      </span>
                    </div>
                    <span className="font-ibm-plex text-xs text-[#6B7280] mt-1 block">{param.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}

        <div className="space-y-3 pt-4" id="platforms">
          <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// supported_platforms'}</span>
          <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5">
            <p className="font-ibm-plex text-xs text-[#6B7280] leading-relaxed mb-3">
              {t('supportedPlatforms')}
            </p>
            <div className="flex flex-wrap gap-2">
              {['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest'].map((p) => (
                <span key={p} className="font-jetbrains text-[11px] text-[#FAFAFA] bg-[#1a1a1a] px-2.5 py-1">{p}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs/api/posts" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
          </Link>
          <Link href="/docs/api/media" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
