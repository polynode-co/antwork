import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import {
  generatePageMetadata,
  faqStructuredData,
  breadcrumbStructuredData,
  siteConfig,
} from '@/lib/seo';
import { StructuredData } from '@/components/seo/structured-data';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button';
import { ArrowRight, Info } from 'lucide-react';

export const revalidate = 3600;

/**
 * The public home for the open-source agent skills.
 *
 * Deliberately `/skills` and not `/open-source`: the skills and the Claude Code
 * plugin are genuinely MIT-licensed, the product is not, and an `/open-source`
 * URL would promise a self-hostable Antwork that does not exist.
 *
 * This page is the landing target for the registry listings (ClawHub, PulseMCP,
 * mcpservers.org, the official MCP registry). Before it existed, the repo was
 * referenced from exactly one place on the whole site: a sentence of prose
 * inside a troubleshooting FAQ answer.
 */

const REPO_URL = 'https://github.com/iker-gonzalez/antwork-skills';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const m = META[locale === 'es' ? 'es' : 'en'];
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development';
  return generatePageMetadata({
    locale,
    title: m.title,
    description: m.description,
    type: 'docs',
    path: '/skills',
    noIndex: isDev,
  });
}

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isEs = locale === 'es';
  const c = CONTENT[isEs ? 'es' : 'en'];
  const localePath = isEs ? '/es' : '';

  return (
    // Header and footer were both missing. With 73 contextual inbound links
    // from the automate cluster and zero outbound, this page was a sink: every
    // link the cluster spent on it flowed in and stopped.
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-14 md:pt-20">
        <div className="max-w-[1200px] mx-auto flex flex-col gap-6">
          <div className="flex items-baseline gap-4">
            <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase">
              {c.eyebrow}
            </span>
            <span className="grow h-px bg-[#EAE7E0]" />
            <span className="font-mono text-[12px] tracking-[0.1em] text-[#A8A29B] hidden sm:inline">
              iker-gonzalez/antwork-skills
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-7 flex flex-col gap-6">
              <h1 className="text-[42px] md:text-[62px] lg:text-[74px] font-extrabold tracking-[-0.035em] leading-[0.98]">
                {c.titleLead} <span className="text-[#FF6D1F]">{c.titleAccent}</span>
              </h1>
              <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[52ch]">
                {c.subtitle}
              </p>
              <div className="flex flex-wrap items-center gap-3.5">
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={raisedClass(
                    'primary',
                    'gap-2.5 px-6 py-3.5 font-sans text-[15px] font-semibold'
                  )}
                >
                  {c.ctaRepo}
                  <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
                </a>
                <Link
                  href="/automate"
                  className={raisedClass(
                    'neutral',
                    'gap-2.5 px-6 py-3.5 font-sans text-[15px] font-medium'
                  )}
                >
                  {c.ctaDocs}
                  <ArrowRight
                    aria-hidden="true"
                    className="w-3.5 h-3.5 text-[#FF6D1F]"
                    strokeWidth={2.5}
                  />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col gap-5">
              <div className={raisedCardClass('bg-[#1A1A1A] p-6')}>
                <div className="flex items-center justify-between mb-4">
                  <span className="font-mono text-[10px] font-bold tracking-[0.24em] text-[#FF6D1F] uppercase">
                    {c.install.title}
                  </span>
                  <span className="flex gap-1.5" aria-hidden="true">
                    <span className="w-[7px] h-[7px] rounded-full bg-[#525252]" />
                    <span className="w-[7px] h-[7px] rounded-full bg-[#525252]" />
                    <span className="w-[7px] h-[7px] rounded-full bg-[#FF6D1F]" />
                  </span>
                </div>
                <pre className="font-mono text-[13px] leading-[1.85] text-[#FDFCF9] whitespace-pre-wrap break-all">
                  <code>{c.install.code}</code>
                </pre>
              </div>
              <p className="font-sans text-[14.5px] leading-[1.6] text-[#555555]">
                {c.install.body}
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-20 md:pt-24">
        <div className="max-w-[1200px] mx-auto flex flex-col gap-20 md:gap-24">
          <section className="flex flex-col gap-7">
            <SectionHead title={c.contents.title} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {c.contents.items.map((item) => (
                <div
                  key={item.name}
                  className={raisedCardClass('bg-[#FDFCF9] p-6 flex flex-col gap-3')}
                >
                  <span className="font-mono text-[13px] text-[#FF6D1F] leading-[1.5]">
                    {item.name}
                  </span>
                  <span className="font-sans text-[15px] leading-[1.7] text-[#555555]">
                    {item.description}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex gap-3 items-start bg-[#FAF7F1] border-l-[3px] border-[#FF6D1F] px-5 py-4">
              <Info
                aria-hidden="true"
                className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5"
                strokeWidth={2}
              />
              <p className="font-sans text-[13.5px] leading-[1.65] text-[#555555]">
                {c.install.note}
              </p>
            </div>
          </section>

          <section className="flex flex-col gap-7">
            <SectionHead title={c.faq.title} />
            <dl className="flex flex-col">
              {c.faq.items.map((item) => (
                <div
                  key={item.question}
                  className="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-2 md:gap-10 py-6 border-t border-[#EAE7E0] last:border-b"
                >
                  <dt className="font-sans text-[17px] font-semibold tracking-[-0.01em]">
                    {item.question}
                  </dt>
                  <dd className="font-sans text-[15.5px] leading-[1.7] text-[#555555]">
                    {item.answer}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          {/* The way out. The FAQ already tells the reader every assistant has
              its own setup page; these are those pages. */}
          <section className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <span className="font-mono text-[11px] font-bold tracking-[0.24em] text-[#A8A29B] uppercase">
                {c.keepGoing}
              </span>
              <span className="grow h-px bg-[#EAE7E0]" />
            </div>
            <div className="flex flex-wrap gap-3.5">
              <OnwardLink href="/automate" label={c.onward.index} />
              <OnwardLink href="/docs/mcp" label={c.onward.docs} />
              <OnwardLink href="/socials" label={c.onward.socials} />
            </div>
          </section>
        </div>
      </div>

      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-20 md:pt-24 pb-20 md:pb-24">
        <div className="max-w-[1200px] mx-auto bg-[#1A1A1A] text-[#FDFCF9] px-8 md:px-14 py-12 md:py-14 flex flex-col md:flex-row md:items-center justify-between gap-8">
          <div className="flex flex-col gap-3 max-w-[640px]">
            <h2 className="text-[30px] md:text-[42px] font-bold tracking-[-0.03em] leading-[1.05]">
              {c.ctaTitle}
            </h2>
            <p className="font-sans text-[16px] leading-[1.6] text-[#FDFCF9]/70">{c.ctaBody}</p>
          </div>
          <Link
            href="/automate"
            className={raisedClass(
              'primary',
              'shrink-0 gap-2.5 px-7 py-4 font-sans text-[16px] font-semibold border-[#FDFCF9]'
            )}
          >
            {c.ctaDocs}
            <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
          </Link>
        </div>
      </section>

      <LandingFooter />

      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: c.title, url: `${siteConfig.url}${localePath}/skills` },
          ]),
          faqStructuredData(c.faq.items),
        ]}
      />
    </div>
  );
}

function SectionHead({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-3.5">
      <span className="w-7 h-0.5 bg-[#FF6D1F]" aria-hidden="true" />
      <h2 className="text-[28px] md:text-[38px] font-bold tracking-[-0.025em] leading-[1.1]">
        {title}
      </h2>
    </div>
  );
}

function OnwardLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href as never}
      className={raisedClass('neutral', 'gap-2.5 px-5 py-3.5 font-sans text-[14.5px] font-medium')}
    >
      {label}
      <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-[#FF6D1F]" strokeWidth={2.5} />
    </Link>
  );
}

const META = {
  en: {
    title: 'Antwork agent skills — open source on GitHub | Antwork',
    description:
      'MIT-licensed Claude Code plugin and agent skills that teach your AI to draft, schedule and publish social posts through Antwork. One install wires up the MCP server too.',
  },
  es: {
    title: 'Skills de Antwork para agentes — código abierto en GitHub | Antwork',
    description:
      'Plugin de Claude Code y skills con licencia MIT que enseñan a tu IA a redactar, programar y publicar posts a través de Antwork. Una instalación conecta también el servidor MCP.',
  },
};

const CONTENT = {
  en: {
    eyebrow: 'Open source · MIT',
    title: 'Agent skills for Antwork',
    // The h1 is split so the product name can take the accent colour; `title`
    // stays whole for the breadcrumb and metadata.
    titleLead: 'Agent skills for',
    titleAccent: 'Antwork',
    keepGoing: 'Keep going',
    onward: {
      index: 'Every AI you can connect',
      docs: 'Connection reference',
      socials: 'All platforms',
    },
    ctaTitle: 'The skills are free. So is getting started.',
    ctaBody:
      'Install the plugin, approve one consent screen, and your assistant can draft, schedule and publish for you.',
    subtitle:
      'Antwork is an MCP server, so any AI can already call it. The skills are the missing half: they teach your assistant the right tool order, the draft-then-publish two-step, and the per-platform limits — so the post ships correctly the first time.',
    ctaRepo: 'View on GitHub',
    ctaDocs: 'Connect your AI',
    install: {
      title: 'Install',
      body:
        'The repo is also a Claude Code plugin marketplace. Installing the plugin connects the Antwork MCP server and loads every skill and agent in one step.',
      code: `/plugin marketplace add iker-gonzalez/antwork-skills
/plugin install antwork-skills@antwork`,
      note:
        'Complete the OAuth prompt and you are done. Prefer not to use the plugin system? The repo ships an install script that copies the skills into ~/.claude/ instead. A free Antwork account is enough — there is no paid gate on MCP access.',
    },
    contents: {
      title: "What's in it",
      items: [
        {
          name: 'antwork',
          description:
            'The orchestrator. Routes /antwork <command> to whichever skill fits what you asked for.',
        },
        {
          name: 'antwork-poster · antwork-calendar · antwork-campaign',
          description:
            'Drafting, batch scheduling across a week or month, and multi-post launch sequences.',
        },
        {
          name: 'antwork-voice · antwork-ideas · antwork-repurpose',
          description:
            'Learning an account’s voice from its own posts, generating ideas grounded in what actually performed, and turning one long piece into platform-native versions.',
        },
        {
          name: 'antwork-analytics · antwork-audit',
          description:
            'Performance reporting, and a five-dimension audit that scores engagement, voice consistency, cadence, content quality and platform coverage.',
        },
        {
          name: 'antwork-setup · antwork-media · antwork-engage',
          description:
            'Connecting accounts and fixing broken ones, attaching images and video, and replying or retrying failed posts.',
        },
        {
          name: '5 audit subagents + 5 templates',
          description:
            'The audit runs as parallel read-only agents, each owning one dimension, with markdown templates for the reports they produce.',
        },
      ],
    },
    faq: {
      title: 'Questions',
      items: [
        {
          question: 'Do I need a paid Antwork account?',
          answer:
            'No. Your first two connected accounts are free forever, with unlimited posts and workspaces, and there is no plan gate on MCP access. Beyond two accounts it is $5 per account per month — the limits change, not the capability.',
        },
        {
          question: 'Which assistants can use this?',
          answer:
            'The plugin is Claude Code specific. The underlying MCP server works with Claude, ChatGPT, OpenClaw, Cursor, VS Code, Windsurf and Gemini CLI — each has its own setup page in the docs.',
        },
        {
          question: 'Is Antwork itself open source?',
          answer:
            'Not today. The skills, the agents and the plugin are MIT-licensed and public. The hosted product is not, and there is no self-hostable build.',
        },
        {
          question: 'Can I contribute a skill?',
          answer:
            'Yes. Each skill is a SKILL.md file with YAML frontmatter and markdown instructions. Pull requests are welcome on GitHub.',
        },
      ],
    },
  },
  es: {
    eyebrow: 'Código abierto · MIT',
    titleLead: 'Skills de agente para',
    titleAccent: 'Antwork',
    keepGoing: 'Sigue',
    onward: {
      index: 'Todas las IA que puedes conectar',
      docs: 'Referencia de conexión',
      socials: 'Todas las plataformas',
    },
    ctaTitle: 'Las skills son gratis. Empezar también.',
    ctaBody:
      'Instala el plugin, aprueba una pantalla de consentimiento, y tu asistente puede redactar, programar y publicar por ti.',
    title: 'Skills de Antwork para agentes',
    subtitle:
      'Antwork es un servidor MCP, así que cualquier IA puede llamarlo. Las skills son la otra mitad: le enseñan a tu asistente el orden correcto de herramientas, el paso doble de borrador y publicación, y los límites de cada plataforma, para que el post salga bien a la primera.',
    ctaRepo: 'Ver en GitHub',
    ctaDocs: 'Conecta tu IA',
    install: {
      title: 'Instalación',
      body:
        'El repositorio es además un marketplace de plugins de Claude Code. Instalar el plugin conecta el servidor MCP de Antwork y carga todas las skills y agentes de una vez.',
      code: `/plugin marketplace add iker-gonzalez/antwork-skills
/plugin install antwork-skills@antwork`,
      note:
        'Completa el paso de OAuth y listo. ¿Prefieres no usar el sistema de plugins? El repositorio incluye un script que copia las skills en ~/.claude/. Basta con una cuenta gratuita de Antwork: el acceso por MCP no está limitado por plan.',
    },
    contents: {
      title: 'Qué incluye',
      items: [
        {
          name: 'antwork',
          description:
            'El orquestador. Dirige /antwork <comando> a la skill que corresponda a lo que has pedido.',
        },
        {
          name: 'antwork-poster · antwork-calendar · antwork-campaign',
          description:
            'Redacción, programación por lotes de una semana o un mes, y secuencias de lanzamiento con varios posts.',
        },
        {
          name: 'antwork-voice · antwork-ideas · antwork-repurpose',
          description:
            'Aprender la voz de una cuenta a partir de sus propios posts, generar ideas basadas en lo que de verdad funcionó, y convertir un contenido largo en versiones nativas de cada plataforma.',
        },
        {
          name: 'antwork-analytics · antwork-audit',
          description:
            'Informes de rendimiento y una auditoría de cinco dimensiones que puntúa engagement, consistencia de voz, cadencia, calidad del contenido y cobertura de plataformas.',
        },
        {
          name: 'antwork-setup · antwork-media · antwork-engage',
          description:
            'Conectar cuentas y arreglar las que fallan, adjuntar imágenes y vídeo, y responder o reintentar posts fallidos.',
        },
        {
          name: '5 subagentes de auditoría + 5 plantillas',
          description:
            'La auditoría se ejecuta como agentes paralelos de solo lectura, cada uno con una dimensión, con plantillas markdown para los informes que producen.',
        },
      ],
    },
    faq: {
      title: 'Preguntas',
      items: [
        {
          question: '¿Necesito una cuenta de pago de Antwork?',
          answer:
            'No. Tus dos primeras cuentas conectadas son gratis para siempre, con publicaciones y espacios ilimitados, y el acceso por MCP no está limitado por plan. A partir de dos cuentas son 5 $ por cuenta al mes: cambian los límites, no las capacidades.',
        },
        {
          question: '¿Qué asistentes pueden usarlo?',
          answer:
            'El plugin es específico de Claude Code. El servidor MCP funciona con Claude, ChatGPT, OpenClaw, Cursor, VS Code, Windsurf y Gemini CLI: cada uno tiene su propia página de configuración en la documentación.',
        },
        {
          question: '¿Antwork es de código abierto?',
          answer:
            'Hoy no. Las skills, los agentes y el plugin son públicos y con licencia MIT. El producto alojado no lo es, y no existe una versión autoalojable.',
        },
        {
          question: '¿Puedo contribuir una skill?',
          answer:
            'Sí. Cada skill es un archivo SKILL.md con frontmatter YAML e instrucciones en markdown. Las pull requests son bienvenidas en GitHub.',
        },
      ],
    },
  },
};
