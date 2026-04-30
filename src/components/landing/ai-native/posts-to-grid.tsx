import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'

const platforms = [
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
      {platforms.map((p) => (
        <Link
          key={p.name}
          href={`/socials/${p.slug}` as never}
          className="group flex items-center gap-3 px-5 py-4 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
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
          <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
            {p.name}
          </span>
        </Link>
      ))}
    </div>
  )
}
