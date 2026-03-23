import React from 'react'
import Image from 'next/image'

const mcpClients = [
  {
    name: 'claude code',
    logo: '/mcp-clients/claude-code-logo.svg',
    desc: 'add antwork as an mcp server. create and manage posts directly from your terminal while coding.',
  },
  {
    name: 'claude desktop',
    logo: '/mcp-clients/claude-logo.svg',
    desc: 'connect via mcp in claude desktop. ask claude to draft, review, and publish posts conversationally.',
  },
  {
    name: 'cursor',
    logo: '/cursor-logo.png',
    desc: 'use antwork tools inside cursor. manage your social media without leaving your editor.',
  },
  {
    name: 'windsurf',
    logo: '/mcp-clients/windsurf-logo.svg',
    invert: true,
    desc: 'integrate antwork into your windsurf workflow. post, schedule, and analyze from your ide.',
  },
]

export default function IntegrationsSection() {
  return (
    <section className="flex flex-col items-center px-6 md:px-[120px] py-20 gap-12 border-t border-[#1a1a1a]">
      <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">{'// integrations'}</span>
      <h2 className="font-jetbrains text-2xl md:text-4xl font-bold text-[#FAFAFA] lowercase text-center">
        works where you work.
      </h2>
      <p className="font-ibm-plex text-base text-[#6B7280] text-center max-w-[700px] leading-relaxed lowercase">
        antwork runs as an mcp server. any client that supports the model context protocol can use it out of the box.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6 w-full max-w-[1200px]">
        {mcpClients.map((client) => (
          <div
            key={client.name}
            className="flex flex-col items-center gap-5 p-8 border border-[#2a2a2a] bg-[#0F0F0F] text-center"
          >
            <div className="w-16 h-16 flex items-center justify-center">
              <Image
                src={client.logo}
                alt={client.name}
                width={64}
                height={64}
                className={`object-contain ${'invert' in client && client.invert ? 'brightness-0 invert opacity-70' : ''}`}
              />
            </div>
            <h3 className="font-jetbrains text-base font-bold text-[#FAFAFA] lowercase">{client.name}</h3>
            <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">{client.desc}</p>
          </div>
        ))}
      </div>

      {/* REST API callout */}
      <div className="w-full max-w-[1200px] border border-[#2a2a2a] bg-[#0F0F0F] p-8 flex flex-col md:flex-row items-center gap-6 md:gap-12">
        <span className="font-jetbrains text-[40px] font-bold text-[#F59E0B]">{'{}'}</span>
        <div className="flex flex-col gap-2 text-center md:text-left">
          <h3 className="font-jetbrains text-lg font-bold text-[#FAFAFA] lowercase">rest api</h3>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">
            build custom integrations. automate posting from ci/cd pipelines, cron jobs, or your own saas product. any language, any framework.
          </p>
        </div>
      </div>
    </section>
  )
}
