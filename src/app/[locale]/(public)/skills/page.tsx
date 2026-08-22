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
    <>
      <main className="bg-[#FDFCF9] px-6 md:px-12 lg:px-[72px] py-20 md:py-28">
        <div className="max-w-[820px] mx-auto flex flex-col gap-16">
          {/* Hero */}
          <header className="flex flex-col gap-5">
            <p className="font-sans text-[13px] uppercase tracking-[0.12em] text-[#A8A29B]">
              {c.eyebrow}
            </p>
            <h1 className="text-[38px] md:text-[52px] font-bold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
              {c.title}
            </h1>
            <p className="font-sans text-[17px] leading-[1.7] text-[#555555]">
              {c.subtitle}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-lg bg-[#1A1A1A] px-5 py-3 font-sans text-[14px] font-medium text-[#FDFCF9] hover:bg-[#333333] transition-colors"
              >
                {c.ctaRepo}
              </a>
              <Link
                href="/docs/mcp"
                className="inline-flex items-center rounded-lg border border-[#EAE7E0] bg-white px-5 py-3 font-sans text-[14px] font-medium text-[#1A1A1A] hover:border-[#A8A29B] transition-colors"
              >
                {c.ctaDocs}
              </Link>
            </div>
          </header>

          {/* Install */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {c.install.title}
            </h2>
            <p className="font-sans text-[15.5px] leading-[1.75] text-[#555555]">
              {c.install.body}
            </p>
            <pre className="overflow-x-auto rounded-lg bg-[#1A1A1A] px-5 py-4 font-mono text-[13.5px] leading-[1.8] text-[#FDFCF9]">
              <code>{c.install.code}</code>
            </pre>
            <p className="font-sans text-[14px] leading-[1.7] text-[#777777]">
              {c.install.note}
            </p>
          </section>

          {/* What's in it */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {c.contents.title}
            </h2>
            <ul className="flex flex-col gap-4">
              {c.contents.items.map((item) => (
                <li key={item.name} className="flex flex-col gap-1">
                  <span className="font-mono text-[13.5px] text-[#1A1A1A]">
                    {item.name}
                  </span>
                  <span className="font-sans text-[15px] leading-[1.7] text-[#555555]">
                    {item.description}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* FAQ */}
          <section className="flex flex-col gap-5">
            <h2 className="text-[26px] font-bold text-[#1A1A1A] tracking-[-0.01em]">
              {c.faq.title}
            </h2>
            <dl className="flex flex-col gap-6">
              {c.faq.items.map((item) => (
                <div key={item.question} className="flex flex-col gap-1.5">
                  <dt className="font-sans text-[15.5px] font-semibold text-[#1A1A1A]">
                    {item.question}
                  </dt>
                  <dd className="font-sans text-[15px] leading-[1.75] text-[#555555]">
                    {item.answer}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </main>

      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: c.title, url: `${siteConfig.url}${localePath}/skills` },
          ]),
          faqStructuredData(c.faq.items),
        ]}
      />
    </>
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
            'No. The free tier covers one workspace, two connected accounts and 20 posts per cycle, and there is no plan gate on MCP access. Paid plans lift the limits, not the capability.',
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
            'No. El plan gratuito incluye un espacio de trabajo, dos cuentas conectadas y 20 posts por ciclo, y el acceso por MCP no está limitado por plan. Los planes de pago suben los límites, no las capacidades.',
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
