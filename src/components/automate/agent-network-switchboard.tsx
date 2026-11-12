'use client'

import React from 'react'
import Image from 'next/image'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'

type MarkAsset = { src: string; invert: boolean }

export interface SwitchboardAgent {
  id: string
  name: string
  mark: MarkAsset | null
  installKind: string
  /** The agent's hub, `/automate/<slug>`. */
  href: string
}

export interface SwitchboardNetwork {
  slug: string
  name: string
  mark: MarkAsset | null
  /** The network's own page. */
  href: string
  /** What Antwork posts there, from the platform's key facts. */
  detail: string
}

interface SwitchboardLabels {
  agents: string
  networks: string
  antwork: string
  guideTag: string
  guide: (agent: string, network: string) => string
  howAgentPosts: (agent: string) => string
  aboutNetwork: (network: string) => string
  from: string
  to: string
  through: string
  steps: {
    agent: (agent: string, installKind: string) => { title: string; body: string }
    network: (network: string) => { title: string; body: string }
    ask: (agent: string) => { title: string; body: string }
  }
  everyNetwork: string
  everyAgent: string
}

const INSTALL = {
  en: { paste: 'Paste one URL into', command: 'Run one command in', deeplink: 'One click adds Antwork to' },
  es: { paste: 'Pega una URL en', command: 'Ejecuta un comando en', deeplink: 'Un clic añade Antwork a' },
} as const

const LABELS: Record<'en' | 'es', SwitchboardLabels> = {
  en: {
    agents: 'Your AI',
    networks: 'Your networks',
    antwork: 'ANTWORK',
    guideTag: 'GUIDE',
    guide: (a, n) => `${a} × ${n} guide`,
    howAgentPosts: (a) => `How ${a} posts`,
    aboutNetwork: (n) => `About ${n}`,
    from: 'From',
    to: 'to',
    through: 'through Antwork: one connection for every AI and network',
    steps: {
      agent: (a, kind) => ({
        title: `Connect ${a}`,
        body: `${INSTALL.en[kind as keyof typeof INSTALL.en] ?? 'Add Antwork to'} ${a}. No API key.`,
      }),
      network: (n) => ({ title: `Connect ${n}`, body: `Sign in to ${n} from Antwork, once.` }),
      ask: (a) => ({ title: 'Ask in the chat', body: `Ask ${a} to draft and schedule. You approve each post, Antwork publishes it.` }),
    },
    everyNetwork: 'Every network:',
    everyAgent: 'Every AI:',
  },
  es: {
    agents: 'Tu IA',
    networks: 'Tus redes',
    antwork: 'ANTWORK',
    guideTag: 'GUÍA',
    guide: (a, n) => `Guía ${a} × ${n}`,
    howAgentPosts: (a) => `Cómo publica ${a}`,
    aboutNetwork: (n) => `Sobre ${n}`,
    from: 'De',
    to: 'a',
    through: 'a través de Antwork: una conexión para cada IA y cada red',
    steps: {
      agent: (a, kind) => ({
        title: `Conecta ${a}`,
        body: `${INSTALL.es[kind as keyof typeof INSTALL.es] ?? 'Añade Antwork a'} ${a}. Sin clave de API.`,
      }),
      network: (n) => ({ title: `Conecta ${n}`, body: `Inicia sesión en ${n} desde Antwork, una vez.` }),
      ask: (a) => ({ title: 'Pídelo en el chat', body: `Pide a ${a} que redacte y programe. Tú apruebas cada post, Antwork lo publica.` }),
    },
    everyNetwork: 'Todas las redes:',
    everyAgent: 'Todas las IA:',
  },
}

const ROW = 48
const HEAD = 40

/**
 * "A — Switchboard" (desktop) and "C — Sentence builder" (phone) from
 * antwork.pen, 2026-10-22: pick an AI and a network and the route runs through
 * Antwork. One state behind both. Every pick ends on the pair's guide when one
 * exists, the agent's page otherwise.
 */
export function AgentNetworkSwitchboard({
  agents,
  networks,
  guides,
  locale,
  initial,
}: {
  agents: SwitchboardAgent[]
  networks: SwitchboardNetwork[]
  /** `${agentId}:${networkSlug}` for every pair with its own page. */
  guides: string[]
  locale: 'en' | 'es'
  initial: { agent: string; network: string }
}) {
  const labels = LABELS[locale]
  const [agentId, setAgentId] = React.useState(initial.agent)
  const [networkSlug, setNetworkSlug] = React.useState(initial.network)
  const agent = agents.find((a) => a.id === agentId) ?? agents[0]
  const network = networks.find((n) => n.slug === networkSlug) ?? networks[0]
  const guideHref = (a: SwitchboardAgent, n: SwitchboardNetwork) =>
    guides.includes(`${a.id}:${n.slug}`) ? `${a.href}/${n.slug}` : null
  const pairGuide = guideHref(agent, network)
  const primary = pairGuide
    ? { href: pairGuide, label: labels.guide(agent.name, network.name) }
    : { href: agent.href, label: labels.howAgentPosts(agent.name) }

  return (
    <div className="flex flex-col gap-4">
      <Board
        agents={agents}
        networks={networks}
        agent={agent}
        network={network}
        onAgent={setAgentId}
        onNetwork={setNetworkSlug}
        hasGuide={(n) => guideHref(agent, n) !== null}
        labels={labels}
      />
      <Sentence
        agents={agents}
        networks={networks}
        agent={agent}
        network={network}
        onAgent={setAgentId}
        onNetwork={setNetworkSlug}
        labels={labels}
      />

      <div className="flex flex-col gap-4 bg-ink px-5 py-5 text-white md:flex-row md:items-center md:gap-6 md:px-6">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="font-sans text-[20px] font-bold leading-tight">
            {agent.name} × {network.name}
          </span>
          <span className="font-mono text-[10.5px] uppercase leading-[1.5] tracking-[0.12em] text-[#B8B2AA]">
            {network.detail}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={primary.href as never}
            className="inline-flex items-center gap-2 bg-flame px-4 py-[11px] font-sans text-[14px] font-semibold text-white transition-colors hover:bg-[#E85F14]"
          >
            {primary.label}
            <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
          <Link
            href={network.href as never}
            className="inline-flex items-center border border-white/20 px-[15px] py-[10px] font-sans text-[14px] font-semibold text-white transition-colors hover:border-white"
          >
            {labels.aboutNetwork(network.name)}
          </Link>
        </div>
      </div>

      {/* The picker only links the pair on screen; these keep every agent's
          and every network's page one crawlable link from the hub, as the
          grids they replaced did. */}
      <LinkLine label={labels.everyAgent} links={agents.map((a) => ({ key: a.id, href: a.href, name: a.name }))} />
      <LinkLine label={labels.everyNetwork} links={networks.map((n) => ({ key: n.slug, href: n.href, name: n.name }))} />
    </div>
  )
}

function LinkLine({ label, links }: { label: string; links: { key: string; href: string; name: string }[] }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#8C857D]">
      <span>{label}</span>
      {links.map((l) => (
        <Link key={l.key} href={l.href as never} className="text-ink-soft underline-offset-4 hover:text-ink hover:underline">
          {l.name}
        </Link>
      ))}
    </p>
  )
}

function Logo({ mark, name, size }: { mark: MarkAsset | null; name: string; size: number }) {
  const glyph = Math.round(size * 0.6)
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center border border-rule bg-white"
      style={{ width: size, height: size }}
    >
      {mark ? (
        <Image
          src={mark.src}
          alt=""
          aria-hidden
          width={glyph}
          height={glyph}
          className={cn('object-contain', mark.invert && 'brightness-0')}
          style={{ width: glyph, height: glyph }}
          unoptimized
        />
      ) : (
        <span className="font-mono text-[11px] font-semibold text-ink">{name.charAt(0)}</span>
      )}
    </span>
  )
}

/** Desktop: the two lists, and the routes between them through Antwork. */
function Board({
  agents,
  networks,
  agent,
  network,
  onAgent,
  onNetwork,
  hasGuide,
  labels,
}: {
  agents: SwitchboardAgent[]
  networks: SwitchboardNetwork[]
  agent: SwitchboardAgent
  network: SwitchboardNetwork
  onAgent: (id: string) => void
  onNetwork: (slug: string) => void
  hasGuide: (n: SwitchboardNetwork) => boolean
  labels: SwitchboardLabels
}) {
  const height = HEAD + Math.max(agents.length, networks.length) * ROW
  const agentY = (i: number) => HEAD + i * ROW + ROW / 2
  // The shorter list sits centred against the longer one.
  const netOffset = HEAD + ((Math.max(agents.length, networks.length) - networks.length) * ROW) / 2
  const agentOffset = HEAD + ((Math.max(agents.length, networks.length) - agents.length) * ROW) / 2
  const netY = (j: number) => netOffset + j * ROW + ROW / 2
  const aY = (i: number) => agentOffset - HEAD + agentY(i)
  const W = 400
  const cx = W / 2
  const cy = height / 2
  const NODE = 34

  return (
    <div className="hidden border border-rule lg:grid lg:grid-cols-[300px_minmax(0,1fr)_300px]">
      <PickList
        title={labels.agents}
        offset={agentOffset - HEAD}
        items={agents.map((a) => ({ key: a.id, name: a.name, mark: a.mark }))}
        selected={agent.id}
        onPick={onAgent}
        side="left"
      />

      <div className="relative bg-paper" style={{ height }} aria-hidden>
        <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none">
          {agents.map((a, i) => {
            const y = aY(i)
            const on = a.id === agent.id
            return (
              <path
                key={a.id}
                d={`M0 ${y} C ${cx * 0.55} ${y}, ${cx * 0.55} ${cy}, ${cx - NODE} ${cy}`}
                fill="none"
                stroke={on ? '#FF6D1F' : '#E5E2DC'}
                strokeWidth={on ? 2 : 1}
                vectorEffect="non-scaling-stroke"
                className="transition-[stroke] duration-200"
              />
            )
          })}
          {networks.map((n, j) => {
            const y = netY(j)
            const on = n.slug === network.slug
            return (
              <path
                key={n.slug}
                d={`M${cx + NODE} ${cy} C ${W - cx * 0.55} ${cy}, ${W - cx * 0.55} ${y}, ${W} ${y}`}
                fill="none"
                stroke={on ? '#FF6D1F' : '#E5E2DC'}
                strokeWidth={on ? 2 : 1}
                vectorEffect="non-scaling-stroke"
                className="transition-[stroke] duration-200"
              />
            )
          })}
        </svg>
        <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2.5">
          <span className="flex h-[68px] w-[68px] items-center justify-center border-[1.5px] border-ink bg-white shadow-[0_3px_0_0_theme(colors.lift)]">
            <Image src="/logo.svg" alt="" width={34} height={34} className="h-[34px] w-[34px]" />
          </span>
          <span className="font-mono text-[10px] font-semibold tracking-[0.18em] text-ink">{labels.antwork}</span>
        </div>
      </div>

      <PickList
        title={labels.networks}
        offset={netOffset - HEAD}
        items={networks.map((n) => ({ key: n.slug, name: n.name, mark: n.mark, tag: hasGuide(n) ? labels.guideTag : undefined }))}
        selected={network.slug}
        onPick={onNetwork}
        side="right"
      />
    </div>
  )
}

function PickList({
  title,
  offset,
  items,
  selected,
  onPick,
  side,
}: {
  title: string
  offset: number
  items: { key: string; name: string; mark: MarkAsset | null; tag?: string }[]
  selected: string
  onPick: (key: string) => void
  side: 'left' | 'right'
}) {
  return (
    <div className={cn('flex flex-col border-rule', side === 'left' ? 'border-r' : 'border-l')}>
      <span className="flex h-[40px] items-center border-b border-rule bg-band px-[18px] font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#8C857D]">
        {title}
      </span>
      {offset > 0 && <span aria-hidden style={{ height: offset }} />}
      <div role="radiogroup" aria-label={title} className="flex flex-col">
        {items.map((item) => {
          const on = item.key === selected
          return (
            <button
              key={item.key}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(item.key)}
              className={cn(
                'flex h-[48px] items-center gap-3 border-b border-rule px-[18px] text-left transition-colors',
                on ? 'bg-flame-tint shadow-[inset_2px_0_0_0_theme(colors.flame.DEFAULT)]' : 'bg-paper hover:bg-white'
              )}
            >
              <Logo mark={item.mark} name={item.name} size={28} />
              <span className={cn('min-w-0 flex-1 truncate font-sans text-[15px] text-ink', on ? 'font-bold' : 'font-medium')}>
                {item.name}
              </span>
              {item.tag && (
                <span className={cn('font-mono text-[9.5px] tracking-[0.13em]', on ? 'text-flame' : 'text-[#8C857D]')}>
                  {item.tag}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Phone and tablet: the pair as a sentence, then the three steps it takes. */
function Sentence({
  agents,
  networks,
  agent,
  network,
  onAgent,
  onNetwork,
  labels,
}: {
  agents: SwitchboardAgent[]
  networks: SwitchboardNetwork[]
  agent: SwitchboardAgent
  network: SwitchboardNetwork
  onAgent: (id: string) => void
  onNetwork: (slug: string) => void
  labels: SwitchboardLabels
}) {
  const steps = [
    labels.steps.agent(agent.name, agent.installKind),
    labels.steps.network(network.name),
    labels.steps.ask(agent.name),
  ]
  return (
    <div className="flex flex-col border border-rule lg:hidden">
      <div className="flex flex-col gap-4 border-b border-rule px-5 py-6 sm:px-7">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 font-sans text-[28px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[34px]">
          <span>{labels.from}</span>
          <Picker
            label={labels.agents}
            value={agent.id}
            onChange={onAgent}
            options={agents.map((a) => ({ value: a.id, label: a.name }))}
            mark={agent.mark}
            name={agent.name}
          />
          <span>{labels.to}</span>
          <Picker
            label={labels.networks}
            value={network.slug}
            onChange={onNetwork}
            options={networks.map((n) => ({ value: n.slug, label: n.name }))}
            mark={network.mark}
            name={network.name}
          />
        </div>
        <span className="flex items-center gap-2 font-sans text-[14px] text-ink-soft">
          <Image src="/logo.svg" alt="" width={18} height={18} className="h-[18px] w-[18px]" />
          {labels.through}
        </span>
      </div>
      <ol className="grid grid-cols-1 sm:grid-cols-3">
        {steps.map((step, i) => (
          <li
            key={i}
            className="flex flex-col gap-2 border-b border-rule px-5 py-5 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0"
          >
            <span className="flex items-baseline gap-2.5">
              <span className="font-mono text-[11px] font-semibold tracking-[0.12em] text-flame">0{i + 1}</span>
              <span className="font-sans text-[16px] font-bold text-ink">{step.title}</span>
            </span>
            <span className="font-sans text-[14px] leading-[1.5] text-ink-soft">{step.body}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** A native select dressed as the word it chooses, so a phone gets its own picker. */
function Picker({
  label,
  value,
  onChange,
  options,
  mark,
  name,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  mark: MarkAsset | null
  name: string
}) {
  return (
    <span className="relative inline-flex items-center gap-2.5 border-b-[3px] border-flame bg-flame-tint py-1.5 pl-2 pr-3 focus-within:outline focus-within:outline-2 focus-within:outline-ink">
      <Logo mark={mark} name={name} size={30} />
      <span>{name}</span>
      <ChevronDown aria-hidden className="h-5 w-5 text-flame" />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  )
}
