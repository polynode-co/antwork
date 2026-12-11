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
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  Callout,
  Pre,
  ToolTable,
} from '@/components/docs/docs-page-layout'
import { ANTWORK_CLAUDE_AI_SKILL_URL } from '@/lib/mcp-setup-prompt'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { PLANS } from '@/lib/billing/entitlements'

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

const REPO_URL = 'https://github.com/polynode-co/antwork-skills'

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
          <Sub>Claude Code</Sub>
          <P>{c.install.body}</P>
          <Pre>{c.install.code}</Pre>
          <P>{c.install.note}</P>
          <Sub>Codex</Sub>
          <P>{c.install.codexBody}</P>
          <Pre>{c.install.codexCode}</Pre>
          <Sub>{c.install.skillsCliTitle}</Sub>
          <P>{c.install.skillsCliBody}</P>
          <Pre>{c.install.skillsCliCode}</Pre>
          <Sub>claude.ai</Sub>
          <P>{c.install.claudeAiBody}</P>
          <P>
            <a
              href={ANTWORK_CLAUDE_AI_SKILL_URL}
              className="text-flame underline hover:no-underline"
            >
              {c.install.claudeAiLink}
            </a>
          </P>
          <P>{c.install.claudeAiNote}</P>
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
        <FaqAccordion items={c.faq.items} />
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
        href="/docs/skills"
        locale={locale}
        title={c.title}
        subtitle={c.ctaBody}
        tocHeaderLabel={isEs ? 'En esta página' : 'On this page'}
        sections={sections}
        contactEmail="iker.gonzalez@antwork.io"
      />
    </>
  )
}

const META = {
  en: {
    title: 'Antwork agent skills — open source on GitHub | Antwork',
    description:
      'MIT-licensed agent skills for Antwork: content calendars, repurposing, campaigns, analytics reports and a scored social audit. A Claude Code plugin, or one upload on claude.ai.',
  },
  es: {
    title: 'Skills de Antwork para agentes — código abierto en GitHub | Antwork',
    description:
      'Skills con licencia MIT para Antwork: calendarios de contenido, reutilización, campañas, informes de analítica y una auditoría puntuada. Plugin de Claude Code o una sola subida en claude.ai.',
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
      'Connect Antwork, add the skills, and ask your assistant to plan next week or audit your accounts.',
    subtitle:
      'Antwork is an MCP server, so any AI can already draft, schedule and publish through it: the server explains those steps itself. The skills add the multi-step work on top: a content calendar planned around what is already scheduled, one piece repurposed for every platform, a campaign arc, ideas grounded in what performed, an analytics report, and a scored audit.',
    ctaRepo: 'View on GitHub',
    ctaDocs: 'Connect your AI',
    install: {
      title: 'Install',
      body:
        'The repo is also a Claude Code plugin marketplace. Installing the plugin connects the Antwork MCP server and loads every skill and agent in one step.',
      claudeAiBody:
        'claude.ai has no plugins, so the same skills come as one ZIP. In claude.ai, open Settings, find Skills, and upload it.',
      claudeAiLink: 'Download the claude.ai skill (ZIP)',
      claudeAiNote:
        'You still connect Antwork as a connector. The ZIP is rebuilt from the GitHub repo on every change, so this link always serves the current version. On claude.ai the audit runs its five dimensions one after another instead of in parallel.',
      code: `/plugin marketplace add polynode-co/antwork-skills
/plugin install antwork@antwork`,
      codexBody:
        'Codex reads the same plugin marketplace, so the first two commands add the skills and the Antwork MCP server, and the third signs you in.',
      codexCode: `codex plugin marketplace add polynode-co/antwork-skills
codex plugin add antwork@antwork
codex mcp login antwork`,
      skillsCliTitle: 'Any agent, with the skills CLI',
      skillsCliBody:
        'The skills CLI (skills.sh) installs the skills into Claude Code, Codex, Cursor and other agents. It installs skills only, so connect the Antwork MCP server once as well.',
      skillsCliCode: `npx skills add polynode-co/antwork-skills
# then connect the server, for example:
claude mcp add --transport http antwork https://api.antwork.io/mcp
codex mcp add antwork --url https://api.antwork.io/mcp`,
      note:
        'Complete the OAuth prompt and you are done. Prefer not to use the plugin system? The repo ships an install script that copies the skills into ~/.claude/ instead. A free Antwork account is enough — there is no paid gate on MCP access.',
    },
    contents: {
      title: "What's in it",
      items: [
        {
          name: 'antwork',
          description:
            'The router. Sends /antwork <command>, or a plain request, to whichever skill fits.',
        },
        {
          name: 'antwork-ship',
          description:
            'Run /antwork ship inside a repo: it reads your recent commits, merged PRs or a release, picks the few worth posting, and drafts them per account in each account’s voice. A post goes out when you ask, or on a schedule you set up.',
        },
        {
          name: 'antwork-calendar · antwork-campaign',
          description:
            'Batch scheduling across a week or month around what is already booked, and multi-post launch sequences.',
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
          name: '5 audit subagents + 5 templates',
          description:
            'In Claude Code the audit runs as parallel read-only agents, each owning one dimension, with markdown templates for the reports they produce.',
        },
      ],
    },
    faq: {
      title: 'Questions',
      items: [
        {
          question: 'Do I need a paid Antwork account?',
          answer:
            `No. MCP access and the skills work on every plan, including Free, which covers ${PLANS.free.accounts} connected accounts and ${PLANS.free.postsPerMonth} posts a month in one workspace. The exception is analytics: antwork-analytics and antwork-audit read metrics through the analytics tools, which come with Pro ($${PLANS.builder.monthlyUsd} a month, ${PLANS.builder.accounts} accounts) and Business ($${PLANS.business.monthlyUsd} a month, ${PLANS.business.accounts} accounts). Both have unlimited posts.`,
        },
        {
          question: 'Which assistants can use this?',
          answer:
            'Claude Code and Codex through the plugin, any agent the skills CLI supports (Cursor among them) with npx skills add, and claude.ai through the ZIP. The underlying MCP server works with Claude, ChatGPT, OpenClaw, Cursor, VS Code, Windsurf and Gemini CLI, each with its own setup page in the docs.',
        },
        {
          question: 'Is Antwork itself open source?',
          answer:
            'Not today. The skills, the agents and the plugin are MIT-licensed and public. The hosted product is not, and there is no self-hostable build.',
        },
        {
          question: 'Do I need the skills to post?',
          answer:
            'No. Drafting, scheduling, publishing and media work through the connector alone, which tells your assistant how. The skills are for the bigger jobs: planning, campaigns, reports and audits.',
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
      'Conecta Antwork, añade las skills y pide a tu asistente que planifique la semana o audite tus cuentas.',
    title: 'Skills de Antwork para agentes',
    subtitle:
      'Antwork es un servidor MCP, así que cualquier IA ya puede redactar, programar y publicar con él: el propio servidor explica esos pasos. Las skills añaden el trabajo de varios pasos: un calendario de contenido planificado alrededor de lo que ya está programado, un contenido adaptado a cada plataforma, el arco de una campaña, ideas basadas en lo que funcionó, un informe de analítica y una auditoría puntuada.',
    ctaRepo: 'Ver en GitHub',
    ctaDocs: 'Conecta tu IA',
    install: {
      title: 'Instalación',
      body:
        'El repositorio es además un marketplace de plugins de Claude Code. Instalar el plugin conecta el servidor MCP de Antwork y carga todas las skills y agentes de una vez.',
      claudeAiBody:
        'claude.ai no tiene plugins, así que las mismas skills vienen en un ZIP. En claude.ai, abre Ajustes, busca Skills y súbelo.',
      claudeAiLink: 'Descargar la skill para claude.ai (ZIP)',
      claudeAiNote:
        'Antwork se sigue conectando como conector. El ZIP se regenera desde el repositorio de GitHub con cada cambio, así que este enlace sirve siempre la versión actual. En claude.ai la auditoría recorre sus cinco dimensiones una tras otra en lugar de en paralelo.',
      code: `/plugin marketplace add polynode-co/antwork-skills
/plugin install antwork@antwork`,
      codexBody:
        'Codex lee el mismo marketplace de plugins, así que los dos primeros comandos añaden las skills y el servidor MCP de Antwork, y el tercero inicia la sesión.',
      codexCode: `codex plugin marketplace add polynode-co/antwork-skills
codex plugin add antwork@antwork
codex mcp login antwork`,
      skillsCliTitle: 'Cualquier agente, con la CLI de skills',
      skillsCliBody:
        'La CLI de skills (skills.sh) instala las skills en Claude Code, Codex, Cursor y otros agentes. Solo instala skills, así que conecta también una vez el servidor MCP de Antwork.',
      skillsCliCode: `npx skills add polynode-co/antwork-skills
# después conecta el servidor, por ejemplo:
claude mcp add --transport http antwork https://api.antwork.io/mcp
codex mcp add antwork --url https://api.antwork.io/mcp`,
      note:
        'Completa el paso de OAuth y listo. ¿Prefieres no usar el sistema de plugins? El repositorio incluye un script que copia las skills en ~/.claude/. Basta con una cuenta gratuita de Antwork: el acceso por MCP no está limitado por plan.',
    },
    contents: {
      title: 'Qué incluye',
      items: [
        {
          name: 'antwork',
          description:
            'El enrutador. Dirige /antwork <comando>, o una petición normal, a la skill que corresponda.',
        },
        {
          name: 'antwork-ship',
          description:
            'Ejecuta /antwork ship dentro de un repositorio: lee tus commits recientes, los PR fusionados o una release, elige los pocos que merecen un post y los redacta por cuenta, con la voz de cada cuenta. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
        },
        {
          name: 'antwork-calendar · antwork-campaign',
          description:
            'Programación por lotes de una semana o un mes alrededor de lo ya reservado, y secuencias de lanzamiento con varios posts.',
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
          name: '5 subagentes de auditoría + 5 plantillas',
          description:
            'En Claude Code la auditoría se ejecuta como agentes paralelos de solo lectura, cada uno con una dimensión, con plantillas markdown para los informes que producen.',
        },
      ],
    },
    faq: {
      title: 'Preguntas',
      items: [
        {
          question: '¿Necesito una cuenta de pago de Antwork?',
          answer:
            `No. El acceso por MCP y las skills funcionan en todos los planes, también en Free, que incluye ${PLANS.free.accounts} cuentas conectadas y ${PLANS.free.postsPerMonth} publicaciones al mes en un espacio de trabajo. La excepción son las analíticas: antwork-analytics y antwork-audit leen las métricas con las herramientas de analíticas, que vienen con Pro (${PLANS.builder.monthlyUsd} $ al mes, ${PLANS.builder.accounts} cuentas) y Business (${PLANS.business.monthlyUsd} $ al mes, ${PLANS.business.accounts} cuentas). Los dos tienen publicaciones ilimitadas.`,
        },
        {
          question: '¿Qué asistentes pueden usarlo?',
          answer:
            'Claude Code y Codex con el plugin, cualquier agente que admita la CLI de skills (Cursor, entre otros) con npx skills add, y claude.ai con el ZIP. El servidor MCP funciona con Claude, ChatGPT, OpenClaw, Cursor, VS Code, Windsurf y Gemini CLI, cada uno con su propia página de configuración en la documentación.',
        },
        {
          question: '¿Antwork es de código abierto?',
          answer:
            'Hoy no. Las skills, los agentes y el plugin son públicos y con licencia MIT. El producto alojado no lo es, y no existe una versión autoalojable.',
        },
        {
          question: '¿Necesito las skills para publicar?',
          answer:
            'No. Redactar, programar, publicar y adjuntar contenido funciona solo con el conector, que le explica a tu asistente cómo hacerlo. Las skills son para los trabajos grandes: planificación, campañas, informes y auditorías.',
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
