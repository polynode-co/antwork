'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'

const aiTools: { name: string; logo: string }[] = [
  { name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png' },
  { name: 'Claude', logo: '/mcp-clients/claude-logo.svg' },
  { name: 'Gemini', logo: '/mcp-clients/gemini-logo.png' },
  { name: 'Cursor', logo: '/cursor-logo.png' },
  { name: 'VS Code', logo: '/vscode-logo.png' },
  { name: 'OpenClaw', logo: '/openclaw-logo.png' },
]

const platforms = [
  { name: 'LinkedIn', logo: '/linkedin-logo.svg' },
  { name: 'Instagram', logo: '/instagram-logo.svg' },
  { name: 'X', logo: '/x-logo.svg' },
  { name: 'Facebook', logo: '/facebook-logo.svg' },
  { name: 'TikTok', logo: '/tiktok-logo.svg' },
  { name: 'Threads', logo: '/threads-logo.webp' },
  { name: 'YouTube', logo: '/youtube-logo.svg' },
  { name: 'Pinterest', logo: '/pinterest-logo.svg' },
]

function Logo({ src, alt }: { src: string; alt: string }) {
  return (
    <span className="relative flex items-center justify-center w-5 h-5 shrink-0">
      <Image
        src={src}
        alt={alt}
        width={20}
        height={20}
        className="object-contain w-full h-full"
        unoptimized
      />
    </span>
  )
}

export function Integrations() {
  const t = useTranslations('aiNative.integrations')
  const headlineLines = t('headline').split('\n')

  return (
    <section id="integrations" className="bg-[#F7F4EE] px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
      {/* Heading */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-10 lg:gap-16 mb-12 md:mb-14">
        <div className="flex flex-col gap-5 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#1A1A1A]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
              {t('eyebrow')}
            </span>
          </div>
          <h2 className="font-playfair font-semibold text-[#1A1A1A] text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headlineLines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </h2>
        </div>
        <p className="font-sans text-[#555555] text-[15px] leading-[1.65] max-w-[340px]">
          {t('description')}
        </p>
      </div>

      {/* AI Tools */}
      <div className="flex flex-col gap-5 mb-10">
        <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#999999]">
          {t('aiToolsLabel')}
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {aiTools.map((tool) => (
            <div
              key={tool.name}
              className="flex items-center gap-3 px-5 py-4 bg-[#FDFCF9] border border-[#E5E2DC]"
            >
              <Logo src={tool.logo} alt={tool.name} />
              <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
                {tool.name}
              </span>
            </div>
          ))}
        </div>
        <p className="font-sans text-[14px] font-medium text-[#1A1A1A]">
          <span className="text-[#FF6D1F] font-bold">+</span>{' '}
          {t('mcpNote')}
        </p>
      </div>

      {/* Platforms */}
      <div className="flex flex-col gap-5">
        <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#999999]">
          {t('platformsLabel')}
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {platforms.map((p) => (
            <div
              key={p.name}
              className="flex items-center gap-3 px-5 py-4 bg-[#FDFCF9] border border-[#E5E2DC]"
            >
              <Logo src={p.logo} alt={p.name} />
              <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
                {p.name}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
