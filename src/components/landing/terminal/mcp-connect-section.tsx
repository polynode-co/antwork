'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'

const mcpClients = [
  { id: 'claudeCode', name: 'Claude Code', logo: '/claude-code-bot-icon.png' },
  { id: 'claudeDesktop', name: 'Claude Desktop', logo: '/mcp-clients/claude-logo.svg' },
  { id: 'chatgpt', name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png', invert: true },
  { id: 'cursor', name: 'Cursor', logo: '/cursor-logo.png' },
  { id: 'vscode', name: 'VS Code', logo: '/vscode-logo.png' },
  { id: 'windsurf', name: 'Windsurf', logo: '/mcp-clients/windsurf-logo.png' },
  { id: 'geminiCli', name: 'Gemini CLI', logo: '/mcp-clients/gemini-logo.png' },
  { id: 'jetbrains', name: 'JetBrains', logo: '/jetbrains-logo.png' },
  { id: 'openclaw', name: 'OpenClaw', logo: '/openclaw-logo.png' },
]

type SetupInstruction = {
  header: string
  lines: { label?: string; value?: string; comment?: string }[]
}

function getSetupInstructions(clientId: string): SetupInstruction {
  switch (clientId) {
    case 'claudeCode':
      return {
        header: 'claude code',
        lines: [
          { comment: '// run in your terminal' },
          { label: '', value: 'claude mcp add antwork https://api.antwork.io/mcp' },
        ],
      }
    case 'claudeDesktop':
      return {
        header: 'claude desktop',
        lines: [
          { comment: '// Settings → Developer → Add MCP Server' },
          { label: 'Name', value: 'antwork' },
          { label: 'Server URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    case 'chatgpt':
      return {
        header: 'chatgpt',
        lines: [
          { comment: '// Settings → Connected Apps → Add MCP Server' },
          { label: 'Name', value: 'antwork' },
          { label: 'Server URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    case 'cursor':
      return {
        header: 'cursor',
        lines: [
          { comment: '// Settings → MCP → Add new MCP server' },
          { label: 'Name', value: 'antwork' },
          { label: 'Type', value: 'sse' },
          { label: 'Server URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    case 'vscode':
      return {
        header: 'vs code',
        lines: [
          { comment: '// .vscode/mcp.json' },
          { label: 'Server', value: 'antwork' },
          { label: 'URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    case 'windsurf':
      return {
        header: 'windsurf',
        lines: [
          { comment: '// Cascade → MCP → Configure' },
          { label: 'Name', value: 'antwork' },
          { label: 'Server URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    case 'geminiCli':
      return {
        header: 'gemini cli',
        lines: [
          { comment: '// settings.json → mcpServers' },
          { label: 'Name', value: 'antwork' },
          { label: 'URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    case 'jetbrains':
      return {
        header: 'jetbrains',
        lines: [
          { comment: '// Settings → AI Assistant → MCP Servers' },
          { label: 'Name', value: 'antwork' },
          { label: 'Server URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    case 'openclaw':
      return {
        header: 'openclaw',
        lines: [
          { comment: '// MCP Servers → Add Server' },
          { label: 'Name', value: 'antwork' },
          { label: 'Server URL', value: 'https://api.antwork.io/mcp' },
        ],
      }
    default:
      return { header: '', lines: [] }
  }
}

export default function McpConnectSection() {
  const t = useTranslations('landing.terminal.mcpConnect')
  const [selected, setSelected] = useState('claudeDesktop')
  const [copied, setCopied] = useState(false)

  const setup = getSetupInstructions(selected)

  const handleCopy = () => {
    const text = setup.lines
      .filter((l) => !l.comment)
      .map((l) => (l.label ? `${l.label}: ${l.value}` : l.value))
      .join('\n')
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <section className="flex flex-col items-center px-6 md:px-[120px] py-20 gap-10 border-t border-[#1a1a1a]">
      <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">
        {t('label')}
      </span>

      <h2 className="font-jetbrains text-2xl md:text-4xl font-bold text-[#FAFAFA] lowercase text-center">
        {t('title')}
      </h2>

      <p className="font-ibm-plex text-base text-[#6B7280] text-center max-w-[700px] leading-relaxed lowercase">
        {t('subtitle')}
      </p>

      {/* MCP Client Tabs */}
      <div className="flex flex-col items-center gap-3 w-full max-w-[800px]">
        {/* Row 1 */}
        <div className="flex flex-wrap justify-center gap-2">
          {mcpClients.slice(0, 5).map((client) => (
            <button
              key={client.id}
              onClick={() => setSelected(client.id)}
              className={`flex items-center gap-2 px-4 py-2 font-jetbrains text-sm lowercase transition-all ${
                selected === client.id
                  ? 'border border-[#444] bg-[#1a1a1a] text-[#FAFAFA]'
                  : 'border border-transparent text-[#6B7280] hover:text-[#999]'
              }`}
            >
              <Image
                src={client.logo}
                alt={client.name}
                width={20}
                height={20}
                className={`object-contain ${client.invert ? 'brightness-0 invert opacity-70' : ''} ${
                  selected === client.id ? 'opacity-100' : 'opacity-50'
                }`}
              />
              {client.name}
            </button>
          ))}
        </div>
        {/* Row 2 */}
        <div className="flex flex-wrap justify-center gap-2">
          {mcpClients.slice(5).map((client) => (
            <button
              key={client.id}
              onClick={() => setSelected(client.id)}
              className={`flex items-center gap-2 px-4 py-2 font-jetbrains text-sm lowercase transition-all ${
                selected === client.id
                  ? 'border border-[#444] bg-[#1a1a1a] text-[#FAFAFA]'
                  : 'border border-transparent text-[#6B7280] hover:text-[#999]'
              }`}
            >
              <Image
                src={client.logo}
                alt={client.name}
                width={20}
                height={20}
                className={`object-contain ${client.invert ? 'brightness-0 invert opacity-70' : ''} ${
                  selected === client.id ? 'opacity-100' : 'opacity-50'
                }`}
              />
              {client.name}
            </button>
          ))}
        </div>
      </div>

      {/* Code Block */}
      <div className="w-full max-w-[800px] border border-[#2a2a2a] bg-[#0F0F0F]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-[#2a2a2a]">
          <span className="font-jetbrains text-sm text-[#6B7280] lowercase">{setup.header}</span>
          <button
            onClick={handleCopy}
            className="flex items-center gap-2 font-jetbrains text-sm text-[#6B7280] hover:text-palette-orange transition-colors lowercase"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
            </svg>
            {copied ? 'copied!' : 'copy'}
          </button>
        </div>
        {/* Content */}
        <div className="px-6 py-6 flex flex-col gap-3">
          {setup.lines.map((line, i) => {
            if (line.comment) {
              return (
                <span key={i} className="font-jetbrains text-sm text-[#6B7280] lowercase">
                  {line.comment}
                </span>
              )
            }
            if (line.label) {
              return (
                <div key={i} className="flex gap-3">
                  <span className="font-jetbrains text-sm text-[#FAFAFA] font-bold lowercase">{line.label}</span>
                  <span className="font-jetbrains text-sm text-palette-orange lowercase">{line.value}</span>
                </div>
              )
            }
            return (
              <span key={i} className="font-jetbrains text-sm text-palette-orange lowercase">
                {line.value}
              </span>
            )
          })}
        </div>
      </div>

      {/* Pagination dots */}
      <div className="flex items-center gap-1.5">
        {mcpClients.map((client) => (
          <button
            key={client.id}
            onClick={() => setSelected(client.id)}
            className={`h-1 rounded-full transition-all ${
              selected === client.id
                ? 'w-5 bg-palette-orange'
                : 'w-2 bg-[#333]'
            }`}
          />
        ))}
      </div>
    </section>
  )
}
