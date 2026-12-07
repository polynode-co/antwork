import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { LanguageSwitcher } from '@/components/ui/language-switcher'
import { CookieSettingsButton } from '@/components/analytics/cookie-banner'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated'
import { REPOSITORY_URL } from '@/lib/repository'
import { formatStars, getShownStars } from '@/lib/github-stars'
import { TrackedRepoLink } from '@/components/open-source/tracked-repo-link'
import type { GitHubLinkLocation } from '@/lib/analytics'

/**
 * The public footer, "Footer M1" in antwork-footer.pen: a kicker, a directory
 * of twelve pages with a mono caption each, the meadow illustration, and one
 * mono line with the credit, Privacy and Terms, cookie settings, the
 * copyright and EN / ES.
 *
 * Since 2026-12-07 (antwork.pen "OS 4 · Footer") the repository and the
 * self-hosting guide have their own cells, and Privacy and Terms moved down
 * to the bottom line.
 *
 * A server component with no client state of its own, so none of its copy
 * reaches the browser bundle; the cookie button and the language switch are
 * the two client islands inside it. The page's closing ask, when there is
 * one, sits above it (`closing-ask.tsx`); this footer has no button.
 */

type DirectoryKey =
  | 'claude'
  | 'chatgpt'
  | 'claudeCode'
  | 'cursor'
  | 'networks'
  | 'integrations'
  | 'docs'
  | 'pricing'
  | 'compare'
  | 'blog'
  | 'github'
  | 'selfHost'

/**
 * Twelve pages in the design's order. Four source hubs are named here; the
 * header's menus list every other source and network, and `/automate`,
 * `/socials`, `/docs` and `/compare` link to the rest.
 */
const DIRECTORY: ReadonlyArray<{
  key: DirectoryKey
  href: string
  short?: boolean
  /** Counted as `github_link_clicked`; `external` opens the repository. */
  track?: { location: GitHubLinkLocation; target: 'repo' | 'guide'; external?: boolean }
}> = [
  { key: 'claude', href: '/automate/claude' },
  { key: 'chatgpt', href: '/automate/chatgpt', short: true },
  { key: 'claudeCode', href: '/automate/claude-code', short: true },
  { key: 'cursor', href: '/automate/cursor', short: true },
  { key: 'networks', href: '/socials', short: true },
  { key: 'integrations', href: '/integrations' },
  { key: 'docs', href: '/docs', short: true },
  { key: 'pricing', href: '/pricing', short: true },
  { key: 'compare', href: '/compare', short: true },
  { key: 'blog', href: '/blog' },
  { key: 'github', href: REPOSITORY_URL, track: { location: 'footer_github', target: 'repo', external: true } },
  { key: 'selfHost', href: '/docs/self-hosting', track: { location: 'footer_self_host', target: 'guide' } },
]

/** " · ★ 312" after the GitHub cell's caption, once the count is shown. */
async function StarSuffix() {
  const stars = await getShownStars()
  return stars === null ? null : <> · ★ {formatStars(stars)}</>
}

const BAR_LINK =
  'underline decoration-white/25 underline-offset-4 transition-colors hover:text-[#F4F2EE] hover:decoration-flame'

/** The illustration's own size: the box keeps this ratio from md up. */
const ART_W = 1584
const ART_H = 672
const ART = '/landing/footer/meadow'
const srcSet = (ext: string) => [800, 1200, 1584].map((w) => `${ART}-${w}.${ext} ${w}w`).join(', ')
/** Below md the box is 330px tall and crops the sides, so the picture is ~2.36 × 330px wide. */
const ART_SIZES = '(max-width: 767px) 780px, 100vw'

const GROUND = '#292824'
const MONO_LINE = 'font-mono text-[12.5px] uppercase tracking-[0.8px]'

export function SiteFooter() {
  const t = useTranslations('aiNative.siteFooter')
  // Networks named in the caption: three on wide screens, two on a phone.
  const more = PUBLIC_PLATFORMS.length - 3
  const moreShort = PUBLIC_PLATFORMS.length - 2

  return (
    <footer className="overflow-hidden border-t border-white/10 text-[#F4F2EE]" style={{ background: GROUND }}>
      <div className="mx-auto flex max-w-[1440px] flex-col items-center px-6 pt-20 lg:pt-[120px]">
        <p className="flex items-center gap-2.5 font-mono text-[12px] uppercase tracking-[0.8px] text-[#B8B2AA] md:text-[14px]">
          <span aria-hidden className="h-2 w-2 shrink-0 bg-flame" />
          {t('kicker')}
        </p>

        <nav
          aria-label={t('navLabel')}
          className="mt-9 grid w-full max-w-[960px] grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 md:mt-12 lg:grid-cols-4 lg:gap-y-10"
        >
          {DIRECTORY.map(({ key, href, short, track }) => {
            const caption = t(`directory.${key}.caption`, { more, moreShort })
            const className =
              'group flex flex-col items-center gap-[9px] rounded-[2px] text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-flame'
            const body = (
              <>
                <span className="font-ibm-plex text-[22px] font-medium leading-[1.3] tracking-[-0.8px] text-[#F4F2EE] transition-colors group-hover:text-flame md:text-[28px]">
                  {t(`directory.${key}.name`)}
                </span>
                <span className="text-balance font-mono text-[11px] uppercase leading-[1.5] tracking-[0.8px] text-[#A8A29A] md:text-[12px]">
                  {short ? (
                    <>
                      <span className="sm:hidden">{t(`directory.${key}.captionShort`, { more, moreShort })}</span>
                      <span className="hidden sm:inline">{caption}</span>
                    </>
                  ) : (
                    caption
                  )}
                  {key === 'github' && <StarSuffix />}
                </span>
              </>
            )
            if (track) {
              return (
                <TrackedRepoLink
                  key={key}
                  href={href}
                  location={track.location}
                  target={track.target}
                  internal={!track.external}
                  className={className}
                >
                  {body}
                </TrackedRepoLink>
              )
            }
            return (
              <Link key={key} href={href as never} className={className}>
                {body}
              </Link>
            )
          })}
        </nav>
      </div>

      <div className="relative mt-14 lg:mt-7">
        {/* The meadow, faded into the ground top and bottom by gradients rather
            than baked into the file. Decorative: it says nothing the page does not. */}
        <div aria-hidden className="relative h-[330px] w-full overflow-hidden md:h-auto md:aspect-[1584/672]">
          <picture>
            <source type="image/avif" srcSet={srcSet('avif')} sizes={ART_SIZES} />
            <source type="image/webp" srcSet={srcSet('webp')} sizes={ART_SIZES} />
            <img
              src={`${ART}-1200.jpg`}
              alt=""
              width={ART_W}
              height={ART_H}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover object-[46%_center] md:object-center"
            />
          </picture>
          <div
            className="absolute inset-x-0 top-0 h-[45%]"
            style={{ background: `linear-gradient(to bottom, ${GROUND} 0%, ${GROUND}cc 40%, ${GROUND}00 100%)` }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-[30%] md:h-[22%]"
            style={{ background: `linear-gradient(to bottom, ${GROUND}00 0%, ${GROUND}b3 55%, ${GROUND} 100%)` }}
          />
        </div>

        {/* Its inline links carry a faint underline: in a line of text,
            colour alone does not mark a link (WCAG 1.4.1). */}
        {/* One mono line over the foot of the picture from xl, where it fits on
            one line in both languages; below that, the same items stacked under
            the picture as in the mobile frame. */}
        <div
          className={`${MONO_LINE} flex flex-col gap-2.5 px-6 pb-6 pt-2 text-[#B8B2AA] md:px-12 xl:absolute xl:inset-x-0 xl:bottom-0 xl:flex-row xl:items-center xl:justify-between xl:gap-4 xl:whitespace-nowrap xl:px-12 xl:py-[18px]`}
        >
          <p className="flex flex-col gap-1.5 xl:flex-row xl:items-center xl:gap-2">
            <span>
              {t('brand')} ·{' '}
              <Link href={'/about' as never} className={BAR_LINK}>
                {t('builtBy')}
              </Link>{' '}
              ·{' '}
              <Link href={'/privacy' as never} className={BAR_LINK}>
                {t('privacy')}
              </Link>{' '}
              ·{' '}
              <Link href={'/terms' as never} className={BAR_LINK}>
                {t('terms')}
              </Link>
            </span>
          </p>
          <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:gap-[18px]">
            <CookieSettingsButton
              label={t('cookieSettings')}
              className="cursor-pointer self-start uppercase transition-colors hover:text-[#F4F2EE] xl:self-auto"
            />
            <div className="flex items-center justify-between gap-4 xl:gap-[18px]">
              <span className="text-[11.5px] xl:text-[12.5px]">
                <span aria-hidden className="hidden xl:inline">· </span>
                {t('copyright', { year: new Date().getFullYear() })}
              </span>
              <span className="flex items-center gap-[18px]">
                <LanguageSwitcher tone="mono" />
                <span aria-hidden className="hidden h-2 w-2 bg-flame xl:block" />
              </span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  )
}
