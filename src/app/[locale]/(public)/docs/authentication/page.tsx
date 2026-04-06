'use client'

import { Link } from '@/i18n/routing'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function AuthenticationPage() {
  const t = useTranslations('docs.authentication')
  const tNav = useTranslations('docs.nav')

  const toc = [
    { id: 'how-it-works', label: 'how it works' },
    { id: 'scopes', label: 'scopes' },
    { id: 'token-lifecycle', label: 'token lifecycle' },
    { id: 'revoking-access', label: 'revoking access' },
  ]

  return (
    <DocsPage toc={toc}>
      <div className="space-y-10">
        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">{t('title')}</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            Antwork uses OAuth 2.1 with PKCE for authentication. No API keys or client secrets needed — your MCP client handles everything automatically.
          </p>
        </div>

        <div className="space-y-3" id="how-it-works">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">how it works</h2>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            When you connect an MCP client to Antwork, authentication happens automatically via a browser-based consent flow:
          </p>
          <ol className="space-y-2 font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed list-none">
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">1.</span> Add the Antwork MCP server URL to your client</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">2.</span> On first use, your browser opens automatically</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">3.</span> Log in to your Antwork account and approve the requested permissions</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">4.</span> You are connected — the client stores tokens and refreshes them automatically</li>
          </ol>
          <CodeBlock title="server url" code={`https://api.antwork.io/mcp`} />
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            No client ID or client secret is required. Antwork uses dynamic client registration (RFC 7591), so your MCP client registers itself automatically.
          </p>
        </div>

        <div className="space-y-3" id="scopes">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">scopes</h2>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            During the consent flow, you will be asked to approve the following permission scopes:
          </p>
          <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-2 font-ibm-plex text-[15px] text-[#6B7280]">
            <div className="flex items-center gap-3"><span className="font-jetbrains text-palette-orange w-16">read</span> <span>View your posts, brand DNA, social accounts, and analytics</span></div>
            <div className="flex items-center gap-3"><span className="font-jetbrains text-palette-orange w-16">write</span> <span>Create and edit draft posts</span></div>
            <div className="flex items-center gap-3"><span className="font-jetbrains text-palette-orange w-16">publish</span> <span>Publish and schedule posts to connected social accounts</span></div>
            <div className="flex items-center gap-3"><span className="font-jetbrains text-palette-orange w-16">media</span> <span>Upload images and media files</span></div>
          </div>
        </div>

        <div className="space-y-3" id="token-lifecycle">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">token lifecycle</h2>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            Access tokens are valid for 1 hour. Your MCP client automatically refreshes them using a refresh token — no manual intervention needed. If a refresh token expires or is revoked, the browser consent flow will open again.
          </p>
        </div>

        <div className="space-y-3" id="revoking-access">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">revoking access</h2>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            You can revoke any connected MCP client from your workspace settings under <span className="font-jetbrains text-[#9CA3AF]">Connected Apps</span>. Revoking access immediately invalidates all tokens for that client.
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
