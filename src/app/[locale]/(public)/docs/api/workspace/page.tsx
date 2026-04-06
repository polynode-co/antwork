'use client'

import { Link } from '@/i18n/routing'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function WorkspaceApiPage() {
  const t = useTranslations('docs.api.workspace')
  const tNav = useTranslations('docs.nav')
  const tSidebar = useTranslations('docs.sidebar')
  const tCommon = useTranslations('docs.common')

  const tools = [
    {
      name: 'whoami',
      desc: t('whoami.desc'),
      example: { prompt: t('whoami.prompt'), tool: 'antwork.whoami', result: t('whoami.result'), info: t('whoami.info') },
      params: [] as { name: string; type: string; required: boolean; desc: string }[],
    },
    {
      name: 'list_workspaces',
      desc: t('listWorkspaces.desc'),
      example: { prompt: t('listWorkspaces.prompt'), tool: 'antwork.list_workspaces', result: t('listWorkspaces.result'), info: t('listWorkspaces.info') },
      params: [],
    },
    {
      name: 'create_workspace',
      desc: t('createWorkspace.desc'),
      example: { prompt: t('createWorkspace.prompt'), tool: 'antwork.create_workspace', result: t('createWorkspace.result'), info: t('createWorkspace.info') },
      params: [
        { name: 'name', type: 'string', required: true, desc: t('createWorkspace.paramName') },
        { name: 'description', type: 'string', required: false, desc: t('createWorkspace.paramDescription') },
      ],
    },
    {
      name: 'update_workspace',
      desc: t('updateWorkspace.desc'),
      example: { prompt: t('updateWorkspace.prompt'), tool: 'antwork.update_workspace', result: t('updateWorkspace.result'), info: t('updateWorkspace.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('updateWorkspace.paramWorkspaceId') },
        { name: 'name', type: 'string', required: false, desc: t('updateWorkspace.paramName') },
        { name: 'description', type: 'string', required: false, desc: t('updateWorkspace.paramDescription') },
      ],
    },
    {
      name: 'get_workspace_context',
      desc: t('getWorkspaceContext.desc'),
      example: { prompt: t('getWorkspaceContext.prompt'), tool: 'antwork.get_workspace_context', result: t('getWorkspaceContext.result'), info: t('getWorkspaceContext.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('getWorkspaceContext.paramWorkspaceId') },
      ],
    },
    {
      name: 'get_workspace_settings',
      desc: t('getWorkspaceSettings.desc'),
      example: { prompt: t('getWorkspaceSettings.prompt'), tool: 'antwork.get_workspace_settings', result: t('getWorkspaceSettings.result'), info: t('getWorkspaceSettings.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('getWorkspaceSettings.paramWorkspaceId') },
      ],
    },
    {
      name: 'update_workspace_settings',
      desc: t('updateWorkspaceSettings.desc'),
      example: { prompt: t('updateWorkspaceSettings.prompt'), tool: 'antwork.update_workspace_settings', result: t('updateWorkspaceSettings.result'), info: t('updateWorkspaceSettings.info') },
      params: [
        { name: 'workspace_id', type: 'string', required: false, desc: t('updateWorkspaceSettings.paramWorkspaceId') },
        { name: 'timezone', type: 'string', required: false, desc: t('updateWorkspaceSettings.paramTimezone') },
        { name: 'preferred_times', type: 'string[]', required: false, desc: t('updateWorkspaceSettings.paramPreferredTimes') },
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

            {tool.params.length > 0 && (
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
            )}
          </div>
        ))}

        <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs/mcp/windsurf" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
          </Link>
          <Link href="/docs/api/posts" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
