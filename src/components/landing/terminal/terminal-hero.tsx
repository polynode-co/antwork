import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'

const platforms = [
  { name: 'LinkedIn', logo: '/linkedin-logo.svg' },
  { name: 'X', logo: '/x-logo.svg', invert: true },
  { name: 'Instagram', logo: '/Instagram_logo_2022.svg.webp', unoptimized: true },
  { name: 'Facebook', logo: '/facebook-logo.svg' },
  { name: 'TikTok', logo: '/tiktok-logo.svg', invert: true },
  { name: 'YouTube', logo: '/youtube-logo.svg' },
  { name: 'Pinterest', logo: '/pinterest-logo.svg' },
  { name: 'Threads', logo: '/threads-white-icon.webp', unoptimized: true },
]

function TerminalPreview() {
  return (
    <div className="w-full max-w-[800px] border border-[#2a2a2a] bg-[#0F0F0F]">
      {/* Terminal header */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-[#1a1a1a]">
        <div className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" />
        <div className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
        <div className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" />
        <span className="ml-2 font-jetbrains text-[11px] text-[#6B7280]">claude code</span>
      </div>
      {/* Terminal body */}
      <div className="px-5 py-5 space-y-1 overflow-x-auto font-jetbrains text-[13px] leading-relaxed">
        <p className="text-[#6B7280]">$ claude</p>
        <p className="text-[#FAFAFA]">&gt; create a linkedin post about our new api launch</p>
        <div className="flex">
          <span className="text-[#6B7280]">&nbsp;&nbsp;using </span>
          <span className="text-palette-orange">antwork.create_post</span>
          <span className="text-[#6B7280]"> ...</span>
        </div>
        <div className="h-2" />
        <div className="flex">
          <span className="text-[#6B7280]">&nbsp;&nbsp;[</span>
          <span className="text-palette-orange">done</span>
          <span className="text-[#6B7280]">{'] post created \u2192 scheduled for 9:00am'}</span>
        </div>
        <div className="flex">
          <span className="text-[#6B7280]">&nbsp;&nbsp;[</span>
          <span className="text-[#06B6D4]">info</span>
          <span className="text-[#6B7280]">] platforms: linkedin, x, instagram</span>
        </div>
      </div>
    </div>
  )
}

function PlatformStrip() {
  return (
    <div className="flex flex-col items-center gap-4 w-full">
      <span className="font-jetbrains text-xs text-[#4B5563] lowercase tracking-wider">{'// supported_platforms'}</span>
      <div className="flex justify-center items-center gap-3 sm:gap-6 md:gap-10">
        {platforms.map((platform) => (
          <div key={platform.name} className="flex flex-col items-center gap-1.5 group">
            <div className="w-6 h-6 sm:w-8 sm:h-8 md:w-10 md:h-10 flex items-center justify-center group-hover:scale-110 transition-transform">
              <Image
                src={platform.logo}
                alt={platform.name}
                width={40}
                height={40}
                className={`object-contain w-full h-full opacity-50 group-hover:opacity-80 transition-opacity ${platform.invert ? 'brightness-0 invert' : ''}`}
                unoptimized={platform.unoptimized}
              />
            </div>
            <span className="hidden sm:block font-jetbrains text-[10px] text-[#4B5563] group-hover:text-[#6B7280] transition-colors lowercase">
              {platform.name.toLowerCase()}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function TerminalHero() {
  return (
    <section className="flex flex-col items-center px-6 md:px-[120px] pt-32 md:pt-40 pb-20 gap-12">
      {/* Badge */}
      <div className="inline-flex items-center gap-2 px-4 py-1.5 border border-[#2a2a2a]">
        <div className="w-1.5 h-1.5 rounded-full bg-palette-orange" />
        <span className="font-jetbrains text-xs text-[#6B7280] lowercase">mcp server now available</span>
      </div>

      {/* Headline + subtitle */}
      <div className="flex flex-col items-center gap-6 max-w-[900px]">
        <h1 className="font-jetbrains text-4xl sm:text-5xl md:text-[64px] font-bold text-[#FAFAFA] lowercase leading-[1.1] text-center">
          social media{'\n'}from your terminal.
        </h1>
        <p className="font-ibm-plex text-base md:text-lg text-[#6B7280] text-center max-w-[700px] leading-relaxed">
          antwork gives your ai agents and scripts the power to create, schedule,
          and analyze social media posts. one api. every platform.
        </p>
      </div>

      {/* Supported platforms */}
      <PlatformStrip />

      {/* CTAs */}
      <div className="flex flex-col sm:flex-row items-center gap-4">
        <Link
          href="/login"
          className="inline-flex items-center px-8 py-3.5 bg-palette-orange font-jetbrains text-sm font-medium text-[#0A0A0A] lowercase hover:bg-palette-orange/90 transition-colors"
        >
          $ start free trial
        </Link>
        <Link
          href="/docs"
          className="inline-flex items-center px-8 py-3.5 border border-[#2a2a2a] font-jetbrains text-sm text-[#FAFAFA] lowercase hover:border-[#3a3a3a] transition-colors"
        >
          read the docs &gt;&gt;
        </Link>
      </div>

      {/* Terminal preview */}
      <TerminalPreview />
    </section>
  )
}
