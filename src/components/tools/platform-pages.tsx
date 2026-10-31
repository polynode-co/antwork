import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { getMessages, createTranslator } from '@/lib/translations';
import { getPlatformConfig } from '@/components/socials/platform-data';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import type { SocialSlug } from '@/lib/cross-links';
import { socialsPath } from '@/components/socials/socials-content';

/**
 * The tool -> `/socials/<platform>` half of the socials <-> tools cross-links
 * (#590). The other half is the "Free tools" block on the socials template.
 *
 * Server-rendered for the same reason `OtherPlatforms` is: these are outbound
 * links a crawler should see in the HTML. Pass `platformsForTool(...)` for a
 * multi-platform tool, or the one platform a best-time leaf is about.
 */
export default function PlatformPages({
  locale,
  platforms,
}: {
  locale: string;
  platforms: SocialSlug[];
}) {
  if (platforms.length === 0) return null;
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.platformPages');
  const name = (slug: SocialSlug) => getPlatformConfig(slug)?.name ?? PLATFORM_BRAND[slug]?.name ?? slug;

  return (
    <section className="py-14 px-4 bg-[#FDFCF9]">
      <div className="container mx-auto">
        <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
          {t('eyebrow')}
        </p>
        <h2 className="font-ibm-plex text-[26px] font-semibold tracking-[-0.5px] text-[#1A1A1A] mb-6">
          {platforms.length === 1
            ? t('titleOne', { platform: name(platforms[0]) })
            : t('titleMany')}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {platforms.map((slug) => (
            <Link
              key={slug}
              href={socialsPath(slug) as never}
              className="group flex items-center justify-between gap-3 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-4 py-3 hover:border-[#FF6D1F] transition-colors"
            >
              <span className="font-ibm-plex text-[14.5px] font-semibold tracking-[-0.15px] text-[#1A1A1A]">
                {t('linkLabel', { platform: name(slug) })}
              </span>
              <ArrowUpRight
                className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors shrink-0"
                aria-hidden
              />
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
