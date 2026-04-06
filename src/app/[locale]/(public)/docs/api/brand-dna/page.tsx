'use client'

import { Link } from '@/i18n/routing'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function BrandDnaApiPage() {
  const t = useTranslations('docs.api.brandDna')
  const tNav = useTranslations('docs.nav')
  const tSidebar = useTranslations('docs.sidebar')
  const tCommon = useTranslations('docs.common')

  const tools = [
    {
      name: 'get_brand_dna',
      desc: t('getBrandDna.desc'),
      example: { prompt: t('getBrandDna.prompt'), tool: 'antwork.get_brand_dna', result: t('getBrandDna.result'), info: t('getBrandDna.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('getBrandDna.paramWorkspaceId') },
      ],
    },
    {
      name: 'get_voice_profiles',
      desc: t('getVoiceProfiles.desc'),
      example: { prompt: t('getVoiceProfiles.prompt'), tool: 'antwork.get_voice_profiles', result: t('getVoiceProfiles.result'), info: t('getVoiceProfiles.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('getVoiceProfiles.paramWorkspaceId') },
      ],
    },
    {
      name: 'update_brand_guidelines',
      desc: t('updateBrandGuidelines.desc'),
      example: { prompt: t('updateBrandGuidelines.prompt'), tool: 'antwork.update_brand_guidelines', result: t('updateBrandGuidelines.result'), info: t('updateBrandGuidelines.info') },
      params: [
        { name: 'tone_of_voice', type: 'string[]', required: false, desc: t('updateBrandGuidelines.paramToneOfVoice') },
        { name: 'target_audience', type: 'string[]', required: false, desc: t('updateBrandGuidelines.paramTargetAudience') },
        { name: 'main_goals', type: 'string[]', required: false, desc: t('updateBrandGuidelines.paramMainGoals') },
        { name: 'additional_guidance', type: 'string', required: false, desc: t('updateBrandGuidelines.paramAdditionalGuidance') },
        { name: 'language', type: 'string', required: false, desc: t('updateBrandGuidelines.paramLanguage') },
        { name: 'include_hashtags', type: 'string', required: false, desc: t('updateBrandGuidelines.paramIncludeHashtags') },
        { name: 'include_emojis', type: 'string', required: false, desc: t('updateBrandGuidelines.paramIncludeEmojis') },
      ],
    },
    {
      name: 'update_brand_identity',
      desc: t('updateBrandIdentity.desc'),
      example: { prompt: t('updateBrandIdentity.prompt'), tool: 'antwork.update_brand_identity', result: t('updateBrandIdentity.result'), info: t('updateBrandIdentity.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('updateBrandIdentity.paramWorkspaceId') },
        { name: 'brand_name', type: 'string', required: false, desc: t('updateBrandIdentity.paramBrandName') },
        { name: 'website', type: 'string', required: false, desc: t('updateBrandIdentity.paramWebsite') },
        { name: 'logo_url', type: 'string', required: false, desc: t('updateBrandIdentity.paramLogoUrl') },
        { name: 'color_primary', type: 'string', required: false, desc: t('updateBrandIdentity.paramColorPrimary') },
        { name: 'color_secondary', type: 'string', required: false, desc: t('updateBrandIdentity.paramColorSecondary') },
        { name: 'color_accent', type: 'string', required: false, desc: t('updateBrandIdentity.paramColorAccent') },
        { name: 'color_background', type: 'string', required: false, desc: t('updateBrandIdentity.paramColorBackground') },
      ],
    },
  ]

  return (
    <DocsPage toc={tools.map((t) => ({ id: t.name, label: t.name }))}>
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

        <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs/api/media" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
          </Link>
          <Link href="/docs/api/analytics" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
