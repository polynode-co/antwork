import React from 'react'

const steps = [
  {
    num: '[1]',
    title: 'connect your accounts',
    desc: 'link linkedin, x, instagram, facebook, bluesky, and tiktok. antwork learns your brand voice from your existing content.',
  },
  {
    num: '[2]',
    title: 'get your api key',
    desc: 'generate an api key from settings. use it with the mcp server, rest api, or any ai agent that supports tool calling.',
  },
  {
    num: '[3]',
    title: 'let your ai post',
    desc: 'claude code, custom agents, or scripts. create drafts, schedule posts, pull analytics. all programmatic, all in your voice.',
  },
]

export default function HowItWorks() {
  return (
    <section className="flex flex-col items-center px-6 md:px-[120px] py-20 gap-12 border-t border-[#1a1a1a]">
      <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">{'// how_it_works'}</span>
      <h2 className="font-jetbrains text-2xl md:text-4xl font-bold text-[#FAFAFA] lowercase text-center">
        three steps. zero ui.
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8 w-full max-w-[1200px]">
        {steps.map((step) => (
          <div
            key={step.num}
            className="flex flex-col gap-4 p-8 border border-[#2a2a2a]"
          >
            <span className="font-jetbrains text-sm font-bold text-palette-orange">{step.num}</span>
            <h3 className="font-jetbrains text-lg font-bold text-[#FAFAFA] lowercase">{step.title}</h3>
            <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">{step.desc}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
