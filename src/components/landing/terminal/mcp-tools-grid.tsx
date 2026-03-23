import React from 'react'

const tools = [
  {
    name: 'create_post',
    desc: 'draft posts with text, hashtags, platform targeting, and scheduling. supports linkedin, x, facebook, instagram, bluesky, tiktok.',
  },
  {
    name: 'get_performance',
    desc: 'pull engagement metrics, impressions, clicks, and reach across all platforms. feed the data back into your content strategy.',
  },
  {
    name: 'get_brand_dna',
    desc: 'retrieve your brand voice, tone, audience, and content strategy. the ai uses this to write posts that sound like you.',
  },
  {
    name: 'list_social_accounts',
    desc: 'see all connected platforms, account status, and voice profile analysis. know what you\'re working with before posting.',
  },
  {
    name: 'schedule_post',
    desc: 'set exact publish times or let antwork pick the optimal slot based on your audience engagement patterns.',
  },
  {
    name: 'get_optimal_posting_times',
    desc: 'ai-analyzed best times to post per platform per day. maximizes visibility based on your actual audience behavior.',
  },
]

export default function McpToolsGrid() {
  return (
    <section className="flex flex-col px-6 md:px-[120px] py-20 gap-12 bg-[#0F0F0F] border-t border-[#1a1a1a]">
      <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">{'// available_tools'}</span>
      <h2 className="font-jetbrains text-2xl md:text-4xl font-bold text-[#FAFAFA] lowercase">
        everything you need. one mcp server.
      </h2>
      <p className="font-ibm-plex text-base text-[#6B7280] leading-relaxed lowercase max-w-[800px]">
        antwork exposes a complete set of tools via the model context protocol. your ai agent can do everything a human can do in the dashboard.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full">
        {tools.map((tool) => (
          <div
            key={tool.name}
            className="flex flex-col gap-2 p-6 border border-[#2a2a2a]"
          >
            <span className="font-jetbrains text-[15px] font-bold text-palette-orange lowercase">{tool.name}</span>
            <p className="font-ibm-plex text-xs text-[#6B7280] leading-relaxed lowercase">{tool.desc}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
