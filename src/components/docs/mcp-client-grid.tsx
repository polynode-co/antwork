import Image from 'next/image'
import { raisedCardClass } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'
import { automationSlug, hasAutomationClient } from '@/lib/automation-pages'

/**
 * Client chooser on `/docs/mcp`, linking into `/automate/<client>`.
 *
 * It pointed at `/docs/mcp/<client>` until those eight pages were retired: they
 * were install instructions for one AI client, generated from the same
 * `MCP_CLIENTS` array as the automate hubs, which do the same job with a fuller
 * page. The grid stayed because the logo carries the recognition — someone
 * scanning for their client finds a Cursor or ChatGPT mark far faster than they
 * read the word, and that is exactly who arrives here.
 *
 * `exclude` survives from the "Other clients" section of the retired pages. It
 * has no caller today; it is one argument and the next surface that lists
 * siblings will want it.
 *
 * Presentational only: the caller supplies its own translated heading and intro,
 * because the surrounding copy differs per surface.
 */
export function McpClientGrid({ exclude }: { exclude?: McpClientId }) {
  // Every card links to its `/automate` page, so a client without one (Windsurf)
  // stays out rather than linking to a 404.
  const clients = MCP_CLIENTS.filter((c) => hasAutomationClient(c.id) && c.id !== exclude)

  return (
    <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 mt-4 list-none p-0">
      {clients.map((client) => (
        <li key={client.id}>
          <Link
            href={`/automate/${automationSlug(client.id)}`}
            className={raisedCardClass('group flex items-center gap-3 p-4 bg-[#FDFCF9]')}
          >
            {/* Decorative: the client name sits immediately beside it, so an alt
                text here would just make screen readers say it twice.
                `invert` flags logos that are white-on-transparent (ChatGPT,
                Windsurf) and would be invisible on the cream background. */}
            <Image
              src={client.logo}
              alt=""
              aria-hidden
              width={22}
              height={22}
              className={`w-[22px] h-[22px] object-contain shrink-0 ${
                client.invert ? 'brightness-0' : ''
              }`}
            />
            <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] leading-tight truncate">
              {client.name}
            </span>
            <span
              aria-hidden
              className="ml-auto font-sans text-[13px] text-[#C9C4BA] group-hover:text-[#FF6D1F] transition-colors"
            >
              →
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
