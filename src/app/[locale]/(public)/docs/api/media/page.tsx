'use client'

import { Link } from '@/i18n/routing'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function MediaApiPage() {
  const t = useTranslations('docs.api.media')
  const tNav = useTranslations('docs.nav')
  const tSidebar = useTranslations('docs.sidebar')
  const tCommon = useTranslations('docs.common')

  const tools = [
    {
      name: 'generate_image',
      desc: t('generateImage.desc'),
      example: { prompt: t('generateImage.prompt'), tool: 'antwork.generate_image', result: t('generateImage.result'), info: t('generateImage.info') },
      params: [
        { name: 'prompt', type: 'string', required: true, desc: t('generateImage.paramPrompt') },
        { name: 'workspace_id', type: 'string', required: false, desc: t('generateImage.paramWorkspaceId') },
        { name: 'reference_image_url', type: 'string', required: false, desc: t('generateImage.paramReferenceImageUrl') },
        { name: 'aspect_ratio', type: 'string', required: false, desc: t('generateImage.paramAspectRatio') },
        { name: 'style', type: 'string', required: false, desc: t('generateImage.paramStyle') },
      ],
    },
    {
      name: 'generate_video',
      desc: t('generateVideo.desc'),
      example: { prompt: t('generateVideo.prompt'), tool: 'antwork.generate_video', result: t('generateVideo.result'), info: t('generateVideo.info') },
      params: [
        { name: 'prompt', type: 'string', required: true, desc: t('generateVideo.paramPrompt') },
        { name: 'workspace_id', type: 'string', required: false, desc: t('generateVideo.paramWorkspaceId') },
        { name: 'aspect_ratio', type: 'string', required: false, desc: t('generateVideo.paramAspectRatio') },
        { name: 'duration_seconds', type: 'number', required: false, desc: t('generateVideo.paramDurationSeconds') },
        { name: 'resolution', type: 'string', required: false, desc: t('generateVideo.paramResolution') },
        { name: 'generate_audio', type: 'boolean', required: false, desc: t('generateVideo.paramGenerateAudio') },
        { name: 'negative_prompt', type: 'string', required: false, desc: t('generateVideo.paramNegativePrompt') },
      ],
    },
    {
      name: 'list_media',
      desc: t('listMedia.desc'),
      example: { prompt: t('listMedia.prompt'), tool: 'antwork.list_media', result: t('listMedia.result'), info: t('listMedia.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('listMedia.paramWorkspaceId') },
        { name: 'media_type', type: 'string', required: false, desc: t('listMedia.paramMediaType') },
        { name: 'limit', type: 'number', required: false, desc: t('listMedia.paramLimit') },
      ],
    },
    {
      name: 'get_media',
      desc: t('getMedia.desc'),
      example: { prompt: t('getMedia.prompt'), tool: 'antwork.get_media', result: t('getMedia.result'), info: t('getMedia.info') },
      params: [
        { name: 'media_id', type: 'string', required: true, desc: t('getMedia.paramMediaId') },
      ],
    },
    {
      name: 'attach_media',
      desc: t('attachMedia.desc'),
      example: { prompt: t('attachMedia.prompt'), tool: 'antwork.attach_media', result: t('attachMedia.result'), info: t('attachMedia.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('attachMedia.paramPostId') },
        { name: 'media_urls', type: 'string[]', required: true, desc: t('attachMedia.paramMediaUrls') },
      ],
    },
    {
      name: 'upload_media',
      desc: t('uploadMedia.desc'),
      example: { prompt: t('uploadMedia.prompt'), tool: 'antwork.upload_media', result: t('uploadMedia.result'), info: t('uploadMedia.info') },
      params: [
        { name: 'image_url', type: 'string', required: false, desc: t('uploadMedia.paramImageUrl') },
        { name: 'image_base64', type: 'string', required: false, desc: t('uploadMedia.paramImageBase64') },
        { name: 'mime_type', type: 'string', required: false, desc: t('uploadMedia.paramMimeType') },
      ],
    },
    {
      name: 'delete_media',
      desc: t('deleteMedia.desc'),
      example: { prompt: t('deleteMedia.prompt'), tool: 'antwork.delete_media', result: t('deleteMedia.result'), info: t('deleteMedia.info') },
      params: [
        { name: 'media_id', type: 'string', required: true, desc: t('deleteMedia.paramMediaId') },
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
          <Link href="/docs/api/social-accounts" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
          </Link>
          <Link href="/docs/api/brand-dna" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
