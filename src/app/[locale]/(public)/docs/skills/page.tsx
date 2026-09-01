import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import {
  generatePageMetadata,
  faqStructuredData,
  breadcrumbStructuredData,
  siteConfig,
} from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { docsNeighbours } from '@/lib/docs-surfaces'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  Callout,
  Pre,
  ToolTable,
} from '@/components/docs/docs-page-layout'

/**
 * The open-source agent skills, inside the docs section.
 *
 * It lived at `/skills` with the marketing chrome and a hero, reached from the
 * automate and socials clusters but from neither the header nor — until it
 * became a sidebar row — the docs section it belongs to. It is reference
 * material: an install block, a list of what the plugin contains, and four
 * questions.
 *
 * Deliberately still not `/open-source`: the skills and the Claude Code plugin
 * are genuinely MIT-licensed, the product is not, and an `/open-source` URL
 * would promise a self-hostable Antwork that does not exist.
 *
 * `/skills` 301s here. It is the landing target for the registry listings
 * (ClawHub, PulseMCP, mcpservers.org, the official MCP registry), so the old
 * URL has to keep resolving — those listings are not ours to edit.
 *
 * CONTENT and META are unchanged from that page, and stay local rather than
 * moving into the message catalogues: every string is built around the plugin's
 * own command names, which only this route knows.
 */

export const revalidate = 3600

const REPO_URL = 'https://github.com/iker-gonzalez/antwork-skills'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const m = META[locale === 'es' ? 'es' : 'en']
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: m.title,
    description: m.description,
    type: 'docs',
    path: '/docs/skills',
    noIndex: isDev,
  })
}

export default async function SkillsDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const isEs = locale === 'es'
  const c = CONTENT[isEs ? 'es' : 'en']
  const localePath = isEs ? '/es' : ''

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: isEs ? 'Qué son' : 'What they are',
      content: (
        <>
          <P>{c.subtitle}</P>
          <Callout>
            {isEs
              ? 'Las skills son MIT y viven en GitHub. El producto no lo es: las skills enseñan a tu asistente a usar Antwork, no lo reemplazan.'
              : 'The skills are MIT and live on GitHub. The product is not: they teach your assistant how to drive Antwork, they do not replace it.'}
          </Callout>
          <P>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="text-flame underline hover:no-underline"
            >
              {c.ctaRepo}
            </a>
          </P>
        </>
      ),
    },
    {
      id: 'install',
      title: c.install.title,
      content: (
        <>
          <P>{c.install.body}</P>
          <Pre>{c.install.code}</Pre>
          <P>{c.install.note}</P>
        </>
      ),
    },
    {
      id: 'contents',
      title: c.contents.title,
      headMeta: String(c.contents.items.length),
      content: (
        <ToolTable
          headers={{
            name: isEs ? 'Skill' : 'Skill',
            desc: isEs ? 'Qué hace' : 'What it does',
          }}
          rows={c.contents.items.map((i) => ({ name: i.name, desc: i.description })) as never}
        />
      ),
    },
    {
      id: 'questions',
      title: c.faq.title,
      headMeta: String(c.faq.items.length),
      content: (
        <>
          {c.faq.items.map((item) => (
            <React.Fragment key={item.question}>
              <Sub>{item.question}</Sub>
              <P>{item.answer}</P>
            </React.Fragment>
          ))}
        </>
      ),
    },
  ]

  return (
    <>
      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Docs', url: `${siteConfig.url}${localePath}/docs` },
          { name: c.title, url: `${siteConfig.url}${localePath}/docs/skills` },
        ])}
      />
      <StructuredData data={faqStructuredData(c.faq.items)} />
      <DocsPageLayout
        eyebrow={c.eyebrow}
        title={c.title}
        subtitle={c.ctaBody}
        breadcrumb={[{ label: 'Docs', href: '/docs' }, c.title]}
        tocHeaderLabel={isEs ? 'En esta página' : 'On this page'}
        sections={sections}
        neighbours={docsNeighbours(locale, '/docs/skills')}
        neighbourLabels={{ prev: isEs ? 'Anterior' : 'Previous', next: isEs ? 'Siguiente' : 'Next' }}
        contactEmail="iker.gonzalez@antwork.io"
      />
    </>
  )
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
