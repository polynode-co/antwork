import React from 'react'
import Image from 'next/image'
import { ChevronRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { raisedClass } from '@/components/ui/raised-button'

/**
 * The destination platforms, in hero order. Exported because `how-it-works`
 * shows the same set in its "Connect your socials" step — one list, so the two
 * surfaces can't drift when a platform is added.
 */
export const POST_PLATFORMS = [
  { name: 'LinkedIn', logo: '/linkedin-logo.svg', slug: 'linkedin' },
  { name: 'Instagram', logo: '/instagram-logo.svg', slug: 'instagram' },
  { name: 'X', logo: '/x-logo.svg', slug: 'x' },
  { name: 'Facebook', logo: '/facebook-logo.svg', slug: 'facebook' },
  { name: 'TikTok', logo: '/tiktok-logo.svg', slug: 'tiktok' },
  { name: 'Threads', logo: '/threads-logo.webp', slug: 'threads' },
  { name: 'YouTube', logo: '/youtube-logo.svg', slug: 'youtube' },
  { name: 'Pinterest', logo: '/pinterest-logo.svg', slug: 'pinterest' },
]

/**
 * Grid of destination platforms — mirrors the install grid's shape
 * (2 cols × 4 rows) so the hero reads as INPUT (AI clients) → OUTPUT (socials).
 * Each card links to its platform-specific marketing page.
 */
export function PostsToGrid() {
  return (
    <div className="grid grid-cols-2 gap-3 w-full">
      {POST_PLATFORMS.map((p) => (
        <Link
          key={p.name}
          href={`/socials/${p.slug}` as never}
          className={raisedClass('neutral', 'group gap-3 px-5 py-4')}
        >
          <span className="relative w-7 h-7 flex items-center justify-center shrink-0">
            <Image
              src={p.logo}
              alt={p.name}
              width={28}
              height={28}
              className="object-contain w-full h-full"
              unoptimized
            />
          </span>
          <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] flex-1 min-w-0 group-hover:text-[#FF6D1F] transition-colors">
            {p.name}
          </span>
          <ChevronRight className="w-4 h-4 shrink-0 text-[#1A1A1A] group-hover:text-[#FF6D1F] group-hover:translate-x-0.5 transition-all" />
        </Link>
      ))}
    </div>
  )
}
