import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'

/**
 * Navigation grid into the per-client MCP setup pages.
 *
 * Replaces a bare row of underlined links. Two reasons it earns a component:
 *
 * 1. It renders in more than one place — the "Other clients" section of every
 *    per-client page, and the client chooser on the parent reference page — and
 *    those must not drift the way the install steps did before
 *    `ClientInstallBlock` was extracted.
 * 2. The logo carries the recognition. People scanning for their client find a
 *    Cursor or ChatGPT mark far faster than they read the word, and these pages
 *    exist precisely for someone who arrived knowing which client they use.
 *
 * Presentational only: the caller supplies its own translated heading and intro,
 * because the surrounding copy differs per surface.
 */
export function McpClientGrid({ exclude }: { exclude?: McpClientId }) {
  const clients = exclude ? MCP_CLIENTS.filter((c) => c.id !== exclude) : MCP_CLIENTS

  return (
    <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 mt-4 list-none p-0">
      {clients.map((client) => (
        <li key={client.id}>
          <Link
            href={`/docs/mcp/${client.id}`}
            className="group flex items-center gap-3 p-3.5 border border-[#E5E2DC] bg-[#FDFCF9] hover:border-[#FF6D1F] hover:bg-[#FAF7F1] transition-colors"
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
