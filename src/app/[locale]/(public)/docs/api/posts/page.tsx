'use client'

import { Link } from '@/i18n/routing'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function PostsApiPage() {
  const t = useTranslations('docs.api.posts')
  const tNav = useTranslations('docs.nav')
  const tSidebar = useTranslations('docs.sidebar')
  const tCommon = useTranslations('docs.common')

  const tools = [
    {
      name: 'generate_post',
      desc: t('generatePost.desc'),
      example: { prompt: t('generatePost.prompt'), tool: 'antwork.generate_post', result: t('generatePost.result'), info: t('generatePost.info') },
      params: [
        { name: 'topic', type: 'string', required: true, desc: t('generatePost.paramTopic') },
        { name: 'platforms', type: 'string[]', required: false, desc: t('generatePost.paramPlatforms') },
        { name: 'goal', type: 'string', required: false, desc: t('generatePost.paramGoal') },
        { name: 'language', type: 'string', required: false, desc: t('generatePost.paramLanguage') },
        { name: 'num_variants', type: 'number', required: false, desc: t('generatePost.paramNumVariants') },
        { name: 'auto_create_draft', type: 'boolean', required: false, desc: t('generatePost.paramAutoCreateDraft') },
      ],
    },
    {
      name: 'create_campaign',
      desc: t('createCampaign.desc'),
      example: { prompt: t('createCampaign.prompt'), tool: 'antwork.create_campaign', result: t('createCampaign.result'), info: t('createCampaign.info') },
      params: [
        { name: 'topic', type: 'string', required: true, desc: t('createCampaign.paramTopic') },
        { name: 'num_posts', type: 'number', required: false, desc: t('createCampaign.paramNumPosts') },
        { name: 'platforms', type: 'string[]', required: false, desc: t('createCampaign.paramPlatforms') },
        { name: 'goal', type: 'string', required: false, desc: t('createCampaign.paramGoal') },
        { name: 'language', type: 'string', required: false, desc: t('createCampaign.paramLanguage') },
        { name: 'auto_create_drafts', type: 'boolean', required: false, desc: t('createCampaign.paramAutoCreateDrafts') },
      ],
    },
    {
      name: 'create_post',
      desc: t('createPost.desc'),
      example: { prompt: t('createPost.prompt'), tool: 'antwork.create_post', result: t('createPost.result'), info: t('createPost.info') },
      params: [
        { name: 'text', type: 'string', required: true, desc: t('createPost.paramText') },
        { name: 'platforms', type: 'string[]', required: false, desc: t('createPost.paramPlatforms') },
        { name: 'hashtags', type: 'string[]', required: false, desc: t('createPost.paramHashtags') },
        { name: 'goal', type: 'string', required: false, desc: t('createPost.paramGoal') },
        { name: 'scheduled_for', type: 'iso 8601', required: false, desc: t('createPost.paramScheduledFor') },
      ],
    },
    {
      name: 'list_posts',
      desc: t('listPosts.desc'),
      example: { prompt: t('listPosts.prompt'), tool: 'antwork.list_posts', result: t('listPosts.result'), info: t('listPosts.info') },
      params: [
        { name: 'status', type: 'string', required: false, desc: t('listPosts.paramStatus') },
        { name: 'limit', type: 'number', required: false, desc: t('listPosts.paramLimit') },
      ],
    },
    {
      name: 'get_post',
      desc: t('getPost.desc'),
      example: { prompt: t('getPost.prompt'), tool: 'antwork.get_post', result: t('getPost.result'), info: t('getPost.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('getPost.paramPostId') },
      ],
    },
    {
      name: 'update_post',
      desc: t('updatePost.desc'),
      example: { prompt: t('updatePost.prompt'), tool: 'antwork.update_post', result: t('updatePost.result'), info: t('updatePost.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('updatePost.paramPostId') },
        { name: 'text', type: 'string', required: false, desc: t('updatePost.paramText') },
        { name: 'platforms', type: 'string[]', required: false, desc: t('updatePost.paramPlatforms') },
        { name: 'hashtags', type: 'string[]', required: false, desc: t('updatePost.paramHashtags') },
        { name: 'goal', type: 'string', required: false, desc: t('updatePost.paramGoal') },
        { name: 'status', type: 'string', required: false, desc: t('updatePost.paramStatus') },
        { name: 'scheduled_for', type: 'iso 8601', required: false, desc: t('updatePost.paramScheduledFor') },
      ],
    },
    {
      name: 'delete_post',
      desc: t('deletePost.desc'),
      example: { prompt: t('deletePost.prompt'), tool: 'antwork.delete_post', result: t('deletePost.result'), info: t('deletePost.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('deletePost.paramPostId') },
      ],
    },
    {
      name: 'publish_post',
      desc: t('publishPost.desc'),
      example: { prompt: t('publishPost.prompt'), tool: 'antwork.publish_post', result: t('publishPost.result'), info: t('publishPost.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('publishPost.paramPostId') },
      ],
    },
    {
      name: 'schedule_post',
      desc: t('schedulePost.desc'),
      example: { prompt: t('schedulePost.prompt'), tool: 'antwork.schedule_post', result: t('schedulePost.result'), info: t('schedulePost.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('schedulePost.paramPostId') },
        { name: 'scheduled_for', type: 'iso 8601', required: true, desc: t('schedulePost.paramScheduledFor') },
      ],
    },
    {
      name: 'retry_failed_post',
      desc: t('retryFailedPost.desc'),
      example: { prompt: t('retryFailedPost.prompt'), tool: 'antwork.retry_failed_post', result: t('retryFailedPost.result'), info: t('retryFailedPost.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('retryFailedPost.paramPostId') },
      ],
    },
    {
      name: 'duplicate_post',
      desc: t('duplicatePost.desc'),
      example: { prompt: t('duplicatePost.prompt'), tool: 'antwork.duplicate_post', result: t('duplicatePost.result'), info: t('duplicatePost.info') },
      params: [
        { name: 'post_id', type: 'string', required: true, desc: t('duplicatePost.paramPostId') },
        { name: 'platforms', type: 'string[]', required: false, desc: t('duplicatePost.paramPlatforms') },
        { name: 'text', type: 'string', required: false, desc: t('duplicatePost.paramText') },
      ],
    },
    {
      name: 'search_posts',
      desc: t('searchPosts.desc'),
      example: { prompt: t('searchPosts.prompt'), tool: 'antwork.search_posts', result: t('searchPosts.result'), info: t('searchPosts.info') },
      params: [
        { name: 'query', type: 'string', required: true, desc: t('searchPosts.paramQuery') },
        { name: 'status', type: 'string', required: false, desc: t('searchPosts.paramStatus') },
        { name: 'platform', type: 'string', required: false, desc: t('searchPosts.paramPlatform') },
        { name: 'date_from', type: 'iso 8601', required: false, desc: t('searchPosts.paramDateFrom') },
        { name: 'date_to', type: 'iso 8601', required: false, desc: t('searchPosts.paramDateTo') },
        { name: 'limit', type: 'number', required: false, desc: t('searchPosts.paramLimit') },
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
          <Link href="/docs/api/workspace" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
          </Link>
          <Link href="/docs/api/social-accounts" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
