import React from 'react'
import { DotFieldHero, SplitTitle } from '@/components/automate/dot-field-hero'
import { HERO_BUTTON_EXTRA } from '@/components/automate/hero-button'
import { automateAccent } from '@/lib/automate-accent'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, FilePen, Send, ShieldCheck } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { generatePageMetadata, breadcrumbStructuredData, faqStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { ContextBar, GUTTER, OnwardLinks } from '@/components/automate/automate-chrome'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs'
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window'
import { PLANS } from '@/lib/billing/entitlements'
import { AUTOMATE_STANDALONE_SOURCES, type AutomationLocale } from '@/lib/automation-pages'
import { ZAPIER_INVITE_URL } from '@/lib/zapier'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

export const revalidate = 3600

/**
 * `/automate/zapier` — the marketing hub for the Antwork app on Zapier.
 *
 * Zapier is a source like the MCP clients, but not one of them: the app
 * (`integrations/zapier/`) calls the REST API with an Antwork API key, so it
 * has no place in AUTOMATION_MATRIX and gets a page of its own, like
 * `/automate/telegram`. `/docs/zapier` is the reference (scopes, errors, every
 * field); this page says what the app is for and sends readers there.
 *
 * Every claim comes from that app's code: the step names are its
 * `display.label`s, "drafts by default" is `create_draft_post` always sending
 * `draft: true`, and sending is only `schedule_post` or `publish_post`. The
 * beta wording hangs off `ZAPIER_INVITE_URL`, the same switch `/docs/zapier`
 * uses: set it to `null` once the app is listed.
 */

const HREF = '/automate/zapier'
const ZAPIER = AUTOMATE_STANDALONE_SOURCES.find((s) => s.slug === 'zapier')!
const ZAPIER_MARK = { src: ZAPIER.logo, invert: false }

type PageParams = { locale: string }

export async function generateMetadata({ params }: { params: Promise<PageParams> }): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = LABELS[locale === 'es' ? 'es' : 'en']
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t.metaTitle,
    description: t.metaDescription,
    type: 'docs',
    path: HREF,
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<PageParams> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const l: AutomationLocale = locale === 'es' ? 'es' : 'en'
  const localePath = l === 'es' ? '/es' : ''
  const t = LABELS[l]
  const invite = ZAPIER_INVITE_URL

  // Counted and named from the rules file, like every number on these pages.
  const platforms = PUBLIC_PLATFORMS
  const networkNames = platforms.map((p) => getPlatformSpecs(p)?.displayName ?? p)
  const faq = t.faq({
    invite: !!invite,
    networks: joinList(networkNames, t.and),
    free: PLANS.free.accounts,
  })
  const steps = invite ? t.steps : t.steps.slice(1)
  const primary = invite ? { href: invite, label: t.inviteCta } : { href: '/docs/zapier', label: t.docsCta }

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <DotFieldHero
        accent={automateAccent('zapier')}
        title={<SplitTitle text={t.h1} marks={[{ name: 'Zapier', mark: ZAPIER_MARK }]} />}
        lede={t.lede}
        action={
          <a href={primary.href} className={raisedButtonClass('primary', 'lg', HERO_BUTTON_EXTRA)}>
            {primary.label}
            <ArrowRight aria-hidden="true" className="w-[18px] h-[18px]" strokeWidth={2.5} />
          </a>
        }
        caption={invite ? t.fineInvite : t.finePublic}
        chips={[invite ? t.statusInvite : t.statusPublic, t.authValue, t.defaultValue]}
      />

      <ContextBar crumbs={[{ label: t.crumb, href: '/automate' }, { label: 'Zapier' }]} note={t.contextNote} />

      <Band id="steps" eyebrow={t.stepsEyebrow} title={t.stepsTitle} sub={t.stepsSub}>
        <ol className={cn('grid grid-cols-1 gap-4', steps.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
          {steps.map((step, i) => (
            <li key={step.title} className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <span className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full bg-ink font-mono text-[12px] font-bold text-white">
                {i + 1}
              </span>
              <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{step.title}</span>
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{step.body}</span>
            </li>
          ))}
        </ol>
      </Band>

      {/* The app's whole surface: one trigger, three actions, one search. */}
      <Band id="steps-list" eyebrow={t.appEyebrow} title={t.appTitle} sub={t.appSub} alt>
        <ul className="flex flex-col bg-paper border border-[#D8D3C9] rounded-[6px]">
          {t.appSteps(MAX_SCHEDULE_DAYS).map((row) => (
            <li
              key={row.name}
              className="grid grid-cols-1 md:grid-cols-[120px_minmax(0,260px)_minmax(0,1fr)] gap-1.5 md:gap-6 px-5 py-4 border-b border-rule last:border-b-0"
            >
              <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#8C857D] md:pt-[3px]">{row.kind}</span>
              <span className="font-sans text-[15px] font-semibold text-ink">{row.name}</span>
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{row.body}</span>
            </li>
          ))}
        </ul>
        <Link
          href={'/docs/zapier' as never}
          className="inline-flex items-center gap-1.5 font-sans text-[13.5px] font-semibold text-flame hover:text-ink transition-colors"
        >
          {t.docsLink}
          <ArrowRight aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2.5} />
        </Link>
      </Band>

      <Band id="drafts" eyebrow={t.rulesEyebrow} title={t.rulesTitle}>
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {t.rules.map((rule, i) => {
            const Icon = [FilePen, Send, ShieldCheck][i] ?? FilePen
            return (
              <li key={rule.title} className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
                <Icon aria-hidden="true" className="w-5 h-5 text-flame" strokeWidth={2} />
                <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{rule.title}</span>
                <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{rule.body}</span>
              </li>
            )
          })}
        </ul>
      </Band>

      <Band id="questions" eyebrow={t.faqEyebrow} title={t.faqTitle} alt>
        <FaqAccordion items={faq} />
      </Band>

      <OnwardLinks
        label={t.keepGoing}
        links={[
          { href: '/docs/zapier', label: t.linkDocs },
          { href: '/docs/api/keys', label: t.linkKeys },
          { href: '/automate/n8n', label: t.linkN8n },
          { href: '/automate/make', label: t.linkMake },
          { href: '/automate', label: t.linkIndex },
          { href: '/integrations', label: t.linkIntegrations },
        ]}
      />

      <LandingFooter
        cta={{
          title: t.ctaTitle,
          description: t.ctaBody,
          action: invite ? (
            <a href={invite} className={raisedButtonClass('primary', 'lg', 'self-start md:self-end')}>
              {t.inviteCta}
              <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
            </a>
          ) : (
            <Link href={'/docs/zapier' as never} className={raisedButtonClass('primary', 'lg', 'self-start md:self-end')}>
              {t.docsCta}
              <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
            </Link>
          ),
        }}
      />

      <StructuredData
        data={[
          faqStructuredData(faq),
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.crumb, url: `${siteConfig.url}${localePath}/automate` },
            { name: 'Zapier', url: `${siteConfig.url}${localePath}${HREF}` },
          ]),
        ]}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page-local pieces                                                           */
/* -------------------------------------------------------------------------- */

/** "A, B and C". */
function joinList(items: string[], and: string): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')}${and}${items[items.length - 1]}`
}

function Band({
  id,
  eyebrow,
  title,
  sub,
  alt,
  children,
}: {
  id?: string
  eyebrow: string
  title: string
  sub?: string
  alt?: boolean
  children: React.ReactNode
}) {
  return (
    <section id={id} className={cn('border-t border-rule scroll-mt-20', alt ? 'bg-band' : 'bg-paper')}>
      <div className={cn(GUTTER, 'flex flex-col gap-7 py-14 md:py-[72px]')}>
        <div className="flex flex-col gap-2.5">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] uppercase text-[#8C857D]">{eyebrow}</span>
          <h2 className="font-ibm-plex text-[28px] md:text-[34px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">{title}</h2>
          {sub ? <p className="max-w-[760px] font-sans text-[16px] leading-[25px] text-ink-soft">{sub}</p> : null}
        </div>
        {children}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static copy                                                          */
/* -------------------------------------------------------------------------- */

type FaqInput = { invite: boolean; networks: string; free: number }

const LABELS = {
  en: {
    metaTitle: 'Post to your socials from Zapier: drafts from any Zap | Antwork',
    metaDescription:
      'Antwork for Zapier turns any Zap trigger into a draft for one of your social accounts. Scheduling and publishing are separate steps you add on purpose. Connects with an API key.',
    crumb: 'Automate',
    contextNote: 'REST API · API key',
    heroEyebrow: 'Automate · Zapier',
    h1: 'Post to your socials from Zapier',
    lede: 'Antwork’s Zapier app turns any trigger, a new sheet row, a form answer, an RSS item, into a draft for one of your social accounts. A Zap creates drafts by default. A post only goes out when the Zap has a Schedule Post or Publish Post step for it, or when you send it from Antwork.',
    fineInvite: 'Private beta: the app is invite-only on Zapier for now. It connects with an Antwork API key, not MCP.',
    finePublic: 'It connects with an Antwork API key, not MCP.',
    chipStatus: 'Status',
    statusInvite: 'Invite only',
    statusPublic: 'Available',
    chipAuth: 'Auth',
    authValue: 'API key',
    chipDefault: 'Creates',
    defaultValue: 'Drafts',
    chipPlatforms: 'Platforms',
    inviteCta: 'Get the Zapier invite',
    docsCta: 'Read the Zapier guide',
    stepsLink: 'How to set it up',
    stepsEyebrow: 'Setup',
    stepsTitle: 'Three steps, then build any Zap.',
    stepsSub:
      'You need an Antwork account with at least one social account connected. The key is created once and pasted into Zapier.',
    steps: [
      {
        title: 'Accept the invite',
        body: 'Open the invite link while signed in to Zapier and accept it. Antwork then shows up among your apps when you add a step to a Zap.',
      },
      {
        title: 'Create an Antwork API key',
        body: 'In Antwork, open your workspace, then Settings, Developer, Manage API keys. Name the key Zapier and copy it straight away: it starts with ak_ and is shown once.',
      },
      {
        title: 'Add an Antwork step',
        body: 'In your Zap, add an Antwork action, connect a new account and paste the key into API Key. Pick the workspace and the social account, and map the text from your trigger.',
      },
    ],
    appEyebrow: 'What the app does',
    appTitle: 'One trigger, three actions, one search.',
    appSub: 'Create Draft Post is the step most Zaps need. The two sending steps are there for the Zaps you trust to post on their own.',
    appSteps: (days: number) => [
      {
        kind: 'Action',
        name: 'Create Draft Post',
        body: 'Saves a draft for one social account, with optional media URLs and a proposed time. It never publishes, whatever the trigger sends.',
      },
      {
        kind: 'Action',
        name: 'Schedule Post',
        body: `Schedules an existing post for a time up to ${days} days ahead on Free, or any time on a paid plan. It goes public on the social account at that time.`,
      },
      {
        kind: 'Action',
        name: 'Publish Post Now (Goes Public)',
        body: 'Publishes an existing post right away. It is public as soon as the step runs.',
      },
      {
        kind: 'Search',
        name: 'Find Post',
        body: 'Looks a post up by its ID, so a later step can check it before sending.',
      },
      {
        kind: 'Trigger',
        name: 'New Published Post',
        body: 'Starts a Zap when a post goes live through Antwork, on one account or all of them. Zapier polls for it, so it runs minutes after, not the same second.',
      },
    ],
    docsLink: 'Every field, scope and error in the Zapier guide',
    rulesEyebrow: 'Drafts first',
    rulesTitle: 'Nothing goes public unless you build the step that sends it.',
    rules: [
      {
        title: 'Every Zap starts with a draft',
        body: 'Create Draft Post always saves a draft. Proposed Time only stores a time on it; it does not schedule anything. The draft waits in Antwork with a link to edit it.',
      },
      {
        title: 'Sending is its own step',
        body: 'Only Schedule Post or Publish Post Now sends a post. Leave them out and you review and publish every draft from Antwork yourself.',
      },
      {
        title: 'One account per step',
        body: 'Each draft is for one social account. To post an idea on several accounts, add a step per account with text written for that platform.',
      },
    ],
    faqEyebrow: 'Questions',
    faqTitle: 'Before you build the Zap.',
    faq: ({ invite, networks, free }: FaqInput) => [
      {
        question: 'Can anyone use the Antwork app on Zapier?',
        answer: invite
          ? 'Not from Zapier’s app directory yet. The app is private and in beta, so you join through the invite link on this page. Once accepted, it works like any other app in your Zaps.'
          : 'Yes. Search for Antwork when you add a step to a Zap.',
      },
      {
        question: 'Will a Zap publish without my approval?',
        answer:
          'No. Create Draft Post only saves a draft. A post goes out only if the Zap includes a Schedule Post or Publish Post Now step for it, so leaving those steps out means every post waits for you in Antwork.',
      },
      {
        question: 'Does it use MCP like the AI apps?',
        answer:
          'No. The Zapier app calls Antwork’s REST API with an API key, and the text comes from your Zap. To have an AI write the post in your account’s voice, use n8n or Make, which reach Antwork over MCP, or connect an AI app directly.',
      },
      {
        question: 'Which social networks does it work with?',
        answer: `Every network Antwork publishes to: ${networks}. TikTok posts can be drafted from Zapier; you choose their TikTok settings and send them from Antwork.`,
      },
      {
        question: 'What does it cost?',
        answer: `Nothing extra. Antwork’s Free plan covers ${free} connected social accounts and ${PLANS.free.postsPerMonth} posts a month; Pro is $${PLANS.builder.monthlyUsd} a month for ${PLANS.builder.accounts} accounts with unlimited posts. Zaps also count against your own Zapier plan.`,
      },
    ],
    keepGoing: 'Keep going',
    linkDocs: 'Zapier guide',
    linkKeys: 'API keys',
    linkN8n: 'Automate with n8n',
    linkMake: 'Automate with Make',
    linkIndex: 'All sources',
    linkIntegrations: 'All integrations',
    ctaTitle: 'Let your Zaps write the drafts.',
    ctaBody: 'Any trigger becomes a draft in Antwork. You decide which Zaps also send.',
    and: ' and ',
  },
  es: {
    metaTitle: 'Publica en tus redes desde Zapier: borradores desde cualquier Zap | Antwork',
    metaDescription:
      'Antwork para Zapier convierte cualquier disparador de un Zap en un borrador para una de tus cuentas sociales. Programar y publicar son pasos aparte que añades a propósito. Se conecta con una clave de API.',
    crumb: 'Automatiza',
    contextNote: 'API REST · clave de API',
    heroEyebrow: 'Automatiza · Zapier',
    h1: 'Publica en tus redes desde Zapier',
    lede: 'La app de Antwork para Zapier convierte cualquier disparador, una fila nueva en una hoja, una respuesta de formulario, un elemento RSS, en un borrador para una de tus cuentas sociales. Un Zap crea borradores por defecto. Una publicación solo sale cuando el Zap tiene un paso Schedule Post o Publish Post para ella, o cuando la envías desde Antwork.',
    fineInvite: 'Beta privada: por ahora la app en Zapier es solo con invitación. Se conecta con una clave de API de Antwork, no por MCP.',
    finePublic: 'Se conecta con una clave de API de Antwork, no por MCP.',
    chipStatus: 'Estado',
    statusInvite: 'Con invitación',
    statusPublic: 'Disponible',
    chipAuth: 'Acceso',
    authValue: 'Clave de API',
    chipDefault: 'Crea',
    defaultValue: 'Borradores',
    chipPlatforms: 'Plataformas',
    inviteCta: 'Consigue la invitación de Zapier',
    docsCta: 'Lee la guía de Zapier',
    stepsLink: 'Cómo configurarlo',
    stepsEyebrow: 'Configuración',
    stepsTitle: 'Tres pasos, y después cualquier Zap.',
    stepsSub:
      'Necesitas una cuenta de Antwork con al menos una cuenta social conectada. La clave se crea una vez y se pega en Zapier.',
    steps: [
      {
        title: 'Acepta la invitación',
        body: 'Abre el enlace de invitación con la sesión de Zapier iniciada y acéptala. Antwork aparecerá entre tus apps al añadir un paso a un Zap.',
      },
      {
        title: 'Crea una clave de API de Antwork',
        body: 'En Antwork, abre tu espacio de trabajo y ve a Configuración, Desarrollador, Gestionar claves de API. Llama a la clave Zapier y cópiala en el momento: empieza por ak_ y solo se muestra una vez.',
      },
      {
        title: 'Añade un paso de Antwork',
        body: 'En tu Zap, añade una acción de Antwork, conecta una cuenta nueva y pega la clave en API Key. Elige el espacio de trabajo y la cuenta social, y mapea el texto desde tu disparador.',
      },
    ],
    appEyebrow: 'Qué hace la app',
    appTitle: 'Un disparador, tres acciones, una búsqueda.',
    appSub: 'Create Draft Post es el paso que necesitan la mayoría de los Zaps. Los dos pasos de envío están para los Zaps en los que confías para publicar solos.',
    appSteps: (days: number) => [
      {
        kind: 'Acción',
        name: 'Create Draft Post',
        body: 'Guarda un borrador para una cuenta social, con URLs de medios y una hora propuesta opcionales. Nunca publica, envíe lo que envíe el disparador.',
      },
      {
        kind: 'Acción',
        name: 'Schedule Post',
        body: `Programa una publicación existente para una hora de hasta ${days} días después en Free, o sin límite en un plan de pago. Se hace pública en la cuenta social a esa hora.`,
      },
      {
        kind: 'Acción',
        name: 'Publish Post Now (Goes Public)',
        body: 'Publica una publicación existente al momento. Es pública en cuanto se ejecuta el paso.',
      },
      {
        kind: 'Búsqueda',
        name: 'Find Post',
        body: 'Busca una publicación por su ID, para que un paso posterior la compruebe antes de enviarla.',
      },
      {
        kind: 'Disparador',
        name: 'New Published Post',
        body: 'Inicia un Zap cuando una publicación sale a través de Antwork, en una cuenta o en todas. Zapier lo consulta cada pocos minutos, así que se ejecuta minutos después, no en el mismo segundo.',
      },
    ],
    docsLink: 'Cada campo, permiso y error en la guía de Zapier',
    rulesEyebrow: 'Primero, borradores',
    rulesTitle: 'Nada se hace público salvo que construyas el paso que lo envía.',
    rules: [
      {
        title: 'Cada Zap empieza con un borrador',
        body: 'Create Draft Post siempre guarda un borrador. Proposed Time solo guarda una hora en él; no programa nada. El borrador espera en Antwork con un enlace para editarlo.',
      },
      {
        title: 'Enviar es un paso aparte',
        body: 'Solo Schedule Post o Publish Post Now envían una publicación. Si los dejas fuera, revisas y publicas cada borrador tú desde Antwork.',
      },
      {
        title: 'Una cuenta por paso',
        body: 'Cada borrador es para una cuenta social. Para publicar una idea en varias cuentas, añade un paso por cuenta con el texto escrito para esa plataforma.',
      },
    ],
    faqEyebrow: 'Preguntas',
    faqTitle: 'Antes de construir el Zap.',
    faq: ({ invite, networks, free }: FaqInput) => [
      {
        question: '¿Puede cualquiera usar la app de Antwork en Zapier?',
        answer: invite
          ? 'Todavía no desde el directorio de apps de Zapier. La app es privada y está en beta, así que entras con el enlace de invitación de esta página. Una vez aceptada, funciona como cualquier otra app en tus Zaps.'
          : 'Sí. Busca Antwork al añadir un paso a un Zap.',
      },
      {
        question: '¿Publicará un Zap sin mi aprobación?',
        answer:
          'No. Create Draft Post solo guarda un borrador. Una publicación sale solo si el Zap incluye un paso Schedule Post o Publish Post Now para ella, así que sin esos pasos cada publicación te espera en Antwork.',
      },
      {
        question: '¿Usa MCP como las apps de IA?',
        answer:
          'No. La app de Zapier llama a la API REST de Antwork con una clave de API, y el texto sale de tu Zap. Para que una IA escriba la publicación con el tono de tu cuenta, usa n8n o Make, que llegan a Antwork por MCP, o conecta directamente una app de IA.',
      },
      {
        question: '¿Con qué redes sociales funciona?',
        answer: `Con todas en las que publica Antwork: ${networks}. Las publicaciones de TikTok se pueden redactar desde Zapier; eliges sus ajustes de TikTok y las envías desde Antwork.`,
      },
      {
        question: '¿Cuánto cuesta?',
        answer: `Nada extra. El plan Free de Antwork cubre ${free} cuentas sociales conectadas y ${PLANS.free.postsPerMonth} publicaciones al mes; Pro cuesta ${PLANS.builder.monthlyUsd} $ al mes por ${PLANS.builder.accounts} cuentas con publicaciones ilimitadas. Los Zaps cuentan además contra tu propio plan de Zapier.`,
      },
    ],
    keepGoing: 'Sigue',
    linkDocs: 'Guía de Zapier',
    linkKeys: 'Claves de API',
    linkN8n: 'Automatiza con n8n',
    linkMake: 'Automatiza con Make',
    linkIndex: 'Todos los orígenes',
    linkIntegrations: 'Todas las integraciones',
    ctaTitle: 'Deja que tus Zaps escriban los borradores.',
    ctaBody: 'Cualquier disparador se convierte en un borrador en Antwork. Tú decides qué Zaps además lo envían.',
    and: ' y ',
  },
} as const
