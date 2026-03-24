import Link from 'next/link'
import { DocsPage } from '@/components/docs/docs-page'

const tools = [
  {
    name: 'list_media',
    desc: 'list media files in the workspace media library. returns uploaded images and videos with urls that can be attached to posts.',
    example: { prompt: 'show me my uploaded images', tool: 'antwork.list_media', result: '8 media files found', info: '6 images, 2 videos' },
    params: [
      { name: 'workspace_id', type: 'string', required: false, desc: 'workspace id or name. optional if user has only one workspace' },
      { name: 'media_type', type: 'string', required: false, desc: 'filter by type: "image", "video", "pdf", or null for all' },
      { name: 'limit', type: 'number', required: false, desc: 'max items to return (default: 30, max: 50)' },
    ],
  },
  {
    name: 'attach_media',
    desc: 'attach media (images or videos) to an existing post. replaces any existing media on the post. required for visual platforms like instagram, tiktok, and pinterest.',
    example: { prompt: 'attach our latest product image to that post', tool: 'antwork.attach_media', result: 'media attached', info: '1 image added to post' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the post id to attach media to' },
      { name: 'media_urls', type: 'string[]', required: true, desc: 'list of media urls (from list_media or firebase storage)' },
    ],
  },
]

export default function MediaApiPage() {
  return (
    <DocsPage toc={tools.map((t) => ({ id: t.name, label: t.name }))}>
      <div className="space-y-10">
        <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
          <span className="text-[#4B5563]">api reference</span>
          <span className="text-[#4B5563]">/</span>
          <span className="text-[#9CA3AF]">media</span>
        </div>

        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">media</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
            browse the workspace media library and attach images or videos to posts. visual platforms like instagram, tiktok, and pinterest require at least one media file.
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
              <span className="font-jetbrains text-[11px] font-semibold text-[#4B5563] tracking-wider uppercase">parameters</span>
              <div className="space-y-0">
                {tool.params.map((param) => (
                  <div key={param.name} className="py-2 border-b border-[#1a1a1a] last:border-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-jetbrains text-xs font-medium text-[#FAFAFA]">{param.name}</span>
                      <span className="font-jetbrains text-xs text-[#06B6D4]">{param.type}</span>
                      <span className={`font-jetbrains text-[10px] ${param.required ? 'text-palette-orange' : 'text-[#4B5563]'}`}>
                        {param.required ? 'required' : 'optional'}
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
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">social accounts</span>
          </Link>
          <Link href="/docs/api/brand-dna" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">brand dna</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
