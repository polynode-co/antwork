import React from 'react'
import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { ArrowRight, CalendarClock, Check, ShieldCheck, Sparkles } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { generatePageMetadata, breadcrumbStructuredData, faqStructuredData, siteConfig } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { AutomateHero, ContextBar, GUTTER, HeroMark } from '@/components/automate/automate-chrome'
import { AntworkLinks, ChatWindow, DraftQuote, ReplyText, ToolChip, UserTurn } from '@/components/automate/chat-proof'
import { CopyButton } from '@/components/docs/copy-button'
import { FaqAccordion } from '@/components/marketing/faq-section'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { type AutomationLocale } from '@/lib/automation-pages'
import { CHATGPT_APP_URL } from '@/lib/mcp-install'

export const revalidate = 3600

/**
 * `/automate/openai-dots`: Antwork from an OpenAI dot, ChatGPT's always-on agent.
 *
 * dot was tested.
 *
 * Sources, read 2026-10-31, and nothing claimed beyond them:
 *   - OpenAI, "Introducing dots" (openai.com/index/introducing-dots/), launched
 *     2026-09-29: proactive assistants that keep working between conversations;
 *     rolling out to Pro and Business Premium, beginning for Enterprise; not on
 *     Free, Go or Plus at launch.
 *   - OpenAI's dots help pages, as quoted in third-party guides (flaviocopes.com/
 *     openai-dots, adaptlypost.com, ramadigital.id): a dot uses "supported
 *     plugins installed and enabled for your account", the same plugins as
 *     ChatGPT with the same permissions; scheduled work lives in the Scheduled
 *     tab; Custom Rules set act / act when told / ask first / hand off, and can't
 *     remove required confirmations; dots "seek authorization" before sending a
 *     message; asking for drafts "doesn't give it permission to send them";
 *     Enterprise, Edu and Healthcare need an admin to turn dots on. None of them
 *     says a developer-mode connector reaches a dot, so the page points to the
 *     official listing only.
 *   - Antwork's side is ours: drafts never publish, `schedule_post` takes
 *     `next_slot`, per-account limits and duplicate warnings (#2355),
 *     `get_performance` findings (#2352), TikTok's one-tap confirmation (#2347).
 *
 * The mark is ChatGPT's own (public/mcp-clients/chatgpt-logo.png): dots live
 * inside ChatGPT and OpenAI publishes no separate dots logo.
 */

const DOTS_MARK = { src: '/mcp-clients/chatgpt-logo.png', invert: true }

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
    path: '/automate/openai-dots',
    noIndex: isDev,
  })
}

export default async function Page({ params }: { params: Promise<PageParams> }) {
  const { locale } = await params
  setRequestLocale(locale)
  const l: AutomationLocale = locale === 'es' ? 'es' : 'en'
  const localePath = l === 'es' ? '/es' : ''
  const t = LABELS[l]

  // Counted from the rules file rather than typed, like every number here.
  const platformCount = Object.keys(PLATFORM_TEXT_LIMITS).length
  const faq = t.faq(platformCount)

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      <ContextBar crumbs={[{ label: t.crumb, href: '/automate' }, { label: 'OpenAI dots' }]} note={t.contextNote} />

      <AutomateHero
        eyebrow={t.heroEyebrow}
        title={t.h1}
        lede={t.lede}
        fine={t.fine}
        mark={<HeroMark mark={DOTS_MARK} label="OpenAI dots" />}
        cta={{ href: CHATGPT_APP_URL, label: t.connect, secondary: { href: '#recurring', label: t.recurringLink } }}
        aside={<DotProof t={t} />}
      />

      {/* The extractable answer: names the plugin route and the plans, so it
          survives being lifted into an AI answer away from the page. */}
      <Band eyebrow={t.shortAnswer} title={t.shortQuestion} alt>
        <div className="flex flex-col lg:flex-row gap-8 lg:gap-10 p-6 md:p-8 bg-paper border-[1.5px] border-ink rounded-[6px] shadow-[0_4px_0_0_theme(colors.lift)]">
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <p className="font-ibm-plex text-[22px] font-bold text-ink">{t.yesLine}</p>
            <p className="font-sans text-[15.5px] leading-[26px] text-ink-soft">{t.answer(platformCount)}</p>
          </div>
          <ul className="lg:w-[380px] shrink-0 flex flex-col gap-4 lg:pl-8 lg:border-l border-rule">
            {t.facts.map((fact, i) => {
              const Icon = [Sparkles, CalendarClock, ShieldCheck][i] ?? Check
              return (
                <li key={fact.title} className="flex gap-3">
                  <Icon aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
                  <span className="flex flex-col gap-[3px]">
                    <span className="font-sans text-[14px] font-semibold text-ink">{fact.title}</span>
                    <span className="font-sans text-[13px] leading-[19px] text-ink-soft">{fact.body}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      </Band>

      <Band id="setup" eyebrow={t.setupEyebrow} title={t.setupTitle} sub={t.setupSub}>
        <Steps steps={t.setupSteps} />
        <a href={CHATGPT_APP_URL} target="_blank" rel="noopener noreferrer" className={raisedButtonClass('primary', 'md', 'self-start')}>
          {t.connect}
          <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
        </a>
      </Band>

      {/* What a dot adds over a chat: work that repeats without you asking. */}
      <Band id="recurring" eyebrow={t.recurringEyebrow} title={t.recurringTitle} sub={t.recurringSub} alt>
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {t.jobs.map((job) => (
            <li key={job.title} className="flex flex-col gap-3 p-6 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <span className="font-mono text-[11px] font-semibold tracking-[0.12em] uppercase text-flame">{job.when}</span>
              <span className="font-ibm-plex text-[18px] font-bold leading-snug text-ink">{job.title}</span>
              <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{job.body}</span>
              <span className="mt-auto flex items-start gap-2 pl-3 pr-2 py-2.5 bg-band border border-rule rounded-[4px]">
                <span className="flex-1 min-w-0 font-sans text-[13px] leading-[19px] text-ink">&ldquo;{job.prompt}&rdquo;</span>
                <CopyButton value={job.prompt} label={t.copy} copiedLabel={t.copied} iconOnly />
              </span>
            </li>
          ))}
        </ul>
      </Band>

      <Band id="approvals" eyebrow={t.approvalsEyebrow} title={t.approvalsTitle} sub={t.approvalsSub}>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {t.guards.map((guard) => (
            <li key={guard.title} className="flex gap-3 p-5 bg-paper border border-[#D8D3C9] rounded-[6px]">
              <ShieldCheck aria-hidden="true" className="w-[18px] h-[18px] shrink-0 mt-[2px] text-flame" strokeWidth={2} />
              <span className="flex flex-col gap-1">
                <span className="font-sans text-[15px] font-semibold text-ink">{guard.title}</span>
                <span className="font-sans text-[14px] leading-[22px] text-ink-soft">{guard.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </Band>

      <Band id="questions" eyebrow={t.faqEyebrow} title={t.faqTitle} alt>
        <FaqAccordion items={faq} />
        <p className="flex flex-wrap gap-x-5 gap-y-1.5 pt-2 font-sans text-[13.5px] text-ink-soft">
          {[
            { href: '/automate/chatgpt', label: t.linkChatGPT },
            { href: '/automate', label: t.linkIndex },
            { href: '/socials', label: t.linkSocials },
            { href: '/docs/mcp', label: t.linkDocs },
          ].map((lnk) => (
            <Link key={lnk.href} href={lnk.href as never} className="underline decoration-rule underline-offset-4 hover:text-ink">
              {lnk.label}
            </Link>
          ))}
        </p>
      </Band>

      <LandingFooter
        cta={{
          title: t.ctaTitle,
          description: t.ctaBody,
          action: (
            <a
              href={CHATGPT_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={raisedButtonClass('primary', 'lg', 'self-start md:self-end')}
            >
              {t.connect}
              <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
            </a>
          ),
        }}
      />

      <StructuredData
        data={[
          faqStructuredData(faq),
          breadcrumbStructuredData([
            { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
            { name: t.crumb, url: `${siteConfig.url}${localePath}/automate` },
            { name: t.h1, url: `${siteConfig.url}${localePath}/automate/openai-dots` },
          ]),
        ]}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Page-local pieces                                                           */
/* -------------------------------------------------------------------------- */

type Labels = (typeof LABELS)['en'] | (typeof LABELS)['es']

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

function Steps({ steps }: { steps: { title: string; body: string }[] }) {
  return (
    <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
  )
}

/**
 * One scheduled run of a dot, drawn the way the other chat proofs are since
 * #1843: the job, the tool calls, the drafts as text and the links into
 * Antwork. Drawn, not recorded.
 */
function DotProof({ t }: { t: Labels }) {
  return (
    <ChatWindow host={t.proof.host}>
      <UserTurn>{t.proof.ask}</UserTurn>
      <ToolChip>antwork · get_performance</ToolChip>
      <ToolChip>antwork · create_campaign</ToolChip>
      <ReplyText>{t.proof.reply}</ReplyText>
      {t.proof.drafts.map(([label, text]) => (
        <DraftQuote key={label} label={label}>
          {text}
        </DraftQuote>
      ))}
      <AntworkLinks links={t.proof.links} />
      <UserTurn>{t.proof.confirm}</UserTurn>
      <ToolChip>antwork · schedule_post</ToolChip>
      <ReplyText>{t.proof.done}</ReplyText>
    </ChatWindow>
  )
}

/* -------------------------------------------------------------------------- */
/* Locale-static copy                                                          */
/* -------------------------------------------------------------------------- */

// This cluster keeps its strings local, like the other standalone pages.
const LABELS = {
  en: {
    metaTitle: 'Schedule social posts with OpenAI dots | Antwork',
    metaDescription:
      'Give your OpenAI dot a recurring social media job: install Antwork from ChatGPT\'s plugin directory and your dot drafts, queues and reports on posts for Instagram, LinkedIn, X and more.',
    crumb: 'Automate',
    contextNote: 'Your dot, Antwork\'s plugin, your approval',
    heroEyebrow: 'Antwork in OpenAI dots',
    h1: 'Run your social media from an OpenAI dot',
    lede:
      'Dots are ChatGPT\'s always-on agents. Install Antwork\'s official plugin in ChatGPT and your dot can draft posts in each account\'s voice, queue them in your posting slots and tell you how they did, on a schedule you set.',
    fine: 'Free for 2 social accounts. Dots need a ChatGPT plan that includes them.',
    connect: 'Open Antwork in ChatGPT',
    recurringLink: 'See recurring jobs',
    shortAnswer: 'Short answer',
    shortQuestion: 'Can an OpenAI dot post to social media?',
    yesLine: 'Yes, through Antwork\'s plugin in ChatGPT.',
    answer: (n: number) =>
      `A dot uses the plugins installed and enabled for your ChatGPT account, with the same permissions. Antwork is an official ChatGPT plugin, so once it is installed your dot can read your recent posts, save drafts, schedule them and read their results across the ${n} networks Antwork supports. Drafting never publishes: scheduling or publishing is a separate step, and your dot asks first unless you tell it otherwise.`,
    facts: [
      { title: 'One plugin, every network', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon and Telegram channels.' },
      { title: 'Work that repeats', body: 'A dot can run on a schedule, so a weekly batch or a Friday recap happens without you opening a chat.' },
      { title: 'You stay the publisher', body: 'Drafts stay drafts, and a dot asks before it acts on your accounts unless your rules say otherwise.' },
    ],
    setupEyebrow: 'Setup',
    setupTitle: 'Give your dot Antwork',
    setupSub: 'The plugin is the same one ChatGPT uses in a chat, so you install it once.',
    setupSteps: [
      {
        title: 'Install the plugin',
        body: 'Open Antwork in ChatGPT\'s plugin directory, connect it and sign in to Antwork. There is no API key and no server URL to paste.',
      },
      {
        title: 'Check it is enabled',
        body: 'In ChatGPT, make sure Antwork is enabled under Plugins. A dot only uses plugins that are installed and enabled for your account.',
      },
      {
        title: 'Give your dot a job',
        body: 'Tell your dot what to do and when, like a weekly batch of drafts. It manages the timing in its Scheduled tab.',
      },
    ],
    recurringEyebrow: 'Recurring jobs',
    recurringTitle: 'Three jobs to hand your dot',
    recurringSub: 'Plain instructions. Your dot picks the Antwork tools each time it runs.',
    jobs: [
      {
        when: 'Every Monday',
        title: 'A week of drafts, queued',
        body: 'Your dot reads what worked, drafts the week in each account\'s voice and, once you approve, puts each post in the next free posting slot.',
        prompt:
          'Every Monday at 9am, draft three LinkedIn posts and three X posts for this week from my latest blog post, in each account\'s usual voice. Show me the drafts, and once I approve, schedule them into my next free posting slots.',
      },
      {
        when: 'Every morning',
        title: 'Failed posts, caught early',
        body: 'A quick check for anything that failed to publish overnight, with the reason and what it needs from you.',
        prompt:
          'Every morning at 8am, check Antwork for posts that failed to publish since yesterday. Tell me why each one failed and what I need to do. Don\'t retry anything without asking me.',
      },
      {
        when: 'Every Friday',
        title: 'The week, in one message',
        body: 'How the week did against the last one, the best and worst posts and what they had in common, and the times your audience responds to most.',
        prompt:
          'Every Friday at 5pm, use Antwork to compare this week\'s posts with last week\'s. Tell me the best and worst post, what the best ones had in common, and when I should post next week.',
      },
    ],
    approvalsEyebrow: 'Approvals',
    approvalsTitle: 'What your dot asks before it acts',
    approvalsSub: 'Two layers decide: your dot\'s own rules in ChatGPT, and what Antwork itself requires.',
    guards: [
      {
        title: 'Your dot\'s Custom Rules',
        body: 'Set how your dot treats Antwork: act without asking, act when you say so, ask first, or hand the step to you. "Ask first" is a good start while you see what it drafts.',
      },
      {
        title: 'Drafts never publish',
        body: 'Antwork saves a draft as a draft. Scheduling and publishing are separate steps, and asking your dot to draft does not give it permission to send.',
      },
      {
        title: 'TikTok asks you',
        body: 'TikTok\'s audience and interaction settings are yours to confirm on every post. Your dot asks you once, "post with your usual settings?", and a yes applies them.',
      },
      {
        title: 'Your limits hold',
        body: 'Posts per day, the gap between posts and your posting slots are set per account in Antwork. A scheduled job can\'t push past them, and drafts that repeat a recent post are flagged.',
      },
    ],
    copy: 'Copy',
    copied: 'Copied',
    faqEyebrow: 'Questions',
    faqTitle: 'Antwork in OpenAI dots, answered',
    faq: (n: number) => [
      {
        question: 'What is an OpenAI dot?',
        answer:
          'Dots are proactive assistants inside ChatGPT that OpenAI launched on 29 September 2026. A dot keeps working on a job between conversations and can run on a schedule, using the plugins you have installed in ChatGPT.',
      },
      {
        question: 'Which ChatGPT plans include dots?',
        answer:
          'OpenAI is rolling dots out to Pro and Business Premium, and beginning for Enterprise, where an admin turns them on (Edu and Healthcare work the same way). They are not on Free, Go or Plus at launch. Antwork itself is free for 2 social accounts on any plan.',
      },
      {
        question: 'Do I need to set up Antwork again for my dot?',
        answer:
          'No. A dot uses the plugins already installed and enabled for your ChatGPT account. If Antwork works in your ChatGPT chats, check it is enabled under Plugins and your dot can use it.',
      },
      {
        question: 'Can I connect Antwork to a dot with a server URL instead?',
        answer:
          'Use the plugin. OpenAI documents that dots use installed plugins, and does not say a connector added by URL in developer mode reaches a dot. Antwork is an official plugin, so there is nothing to paste.',
      },
      {
        question: 'Which networks can my dot post to?',
        answer: `All ${n} that Antwork supports: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon and Telegram channels.`,
      },
      {
        question: 'Will my dot publish without asking me?',
        answer:
          'Drafting never publishes in Antwork, and dots are designed to ask before they act on your accounts. How much it asks is up to your dot\'s Custom Rules; start with "ask first" and loosen it once you trust the drafts.',
      },
      {
        question: 'How do images and videos get onto the posts?',
        answer:
          'Every draft comes back with a link to it in Antwork, including one that opens the media picker, and files from your ChatGPT conversation can be attached directly. Instagram, TikTok, YouTube and Pinterest need an image or video before they can publish.',
      },
    ],
    linkChatGPT: 'Antwork in ChatGPT chats',
    linkIndex: 'Every AI app that works with Antwork',
    linkSocials: 'Posting rules per network',
    linkDocs: 'MCP server docs',
    ctaTitle: 'Hand your dot the posting',
    ctaBody: 'Install Antwork in ChatGPT once, then give your dot its first recurring job.',
    proof: {
      host: 'ChatGPT · your dot · Monday 9:00',
      ask: 'Weekly job: draft this week\'s LinkedIn and X posts from my latest blog post.',
      reply: 'Your best posts last week were short, practical tips. Two drafts in that style:',
      drafts: [
        ['LinkedIn', 'Three things we changed after a month of customer calls, and the one we undid.'],
        ['X', 'We cut our onboarding to one screen. Signups did not drop. Here is what we removed.'],
      ] as [string, string][],
      links: ['Open the drafts in Antwork'],
      confirm: 'Approved. Put them in my next slots.',
      done: 'Scheduled: LinkedIn Tuesday 9:00, X Wednesday 12:30, your next free slots.',
    },
  },
  es: {
    metaTitle: 'Programa publicaciones con OpenAI dots | Antwork',
    metaDescription:
      'Dale a tu dot de OpenAI un trabajo recurrente en redes sociales: instala Antwork desde el directorio de plugins de ChatGPT y tu dot redacta, programa e informa de tus publicaciones en Instagram, LinkedIn, X y más.',
    crumb: 'Automatiza',
    contextNote: 'Tu dot, el plugin de Antwork, tu aprobación',
    heroEyebrow: 'Antwork en OpenAI dots',
    h1: 'Gestiona tus redes sociales desde un dot de OpenAI',
    lede:
      'Los dots son los agentes siempre activos de ChatGPT. Instala el plugin oficial de Antwork en ChatGPT y tu dot podrá redactar publicaciones con la voz de cada cuenta, colocarlas en tus franjas de publicación y contarte cómo han ido, con la frecuencia que tú elijas.',
    fine: 'Gratis para 2 cuentas sociales. Los dots requieren un plan de ChatGPT que los incluya.',
    connect: 'Abrir Antwork en ChatGPT',
    recurringLink: 'Ver trabajos recurrentes',
    shortAnswer: 'Respuesta corta',
    shortQuestion: '¿Puede un dot de OpenAI publicar en redes sociales?',
    yesLine: 'Sí, a través del plugin de Antwork en ChatGPT.',
    answer: (n: number) =>
      `Un dot usa los plugins instalados y activados en tu cuenta de ChatGPT, con los mismos permisos. Antwork es un plugin oficial de ChatGPT, así que, una vez instalado, tu dot puede leer tus publicaciones recientes, guardar borradores, programarlos y leer sus resultados en las ${n} redes que admite Antwork. Redactar nunca publica: programar o publicar es un paso aparte, y tu dot pregunta antes salvo que le digas lo contrario.`,
    facts: [
      { title: 'Un plugin, todas las redes', body: 'Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon y canales de Telegram.' },
      { title: 'Trabajo que se repite', body: 'Un dot puede trabajar con horario, así que el lote semanal o el resumen del viernes ocurren sin que abras un chat.' },
      { title: 'Tú decides qué se publica', body: 'Los borradores se quedan como borradores, y un dot pregunta antes de actuar en tus cuentas salvo que tus reglas digan otra cosa.' },
    ],
    setupEyebrow: 'Configuración',
    setupTitle: 'Dale Antwork a tu dot',
    setupSub: 'Es el mismo plugin que ChatGPT usa en un chat, así que lo instalas una sola vez.',
    setupSteps: [
      {
        title: 'Instala el plugin',
        body: 'Abre Antwork en el directorio de plugins de ChatGPT, conéctalo e inicia sesión en Antwork. Sin clave de API y sin URL de servidor que pegar.',
      },
      {
        title: 'Comprueba que está activado',
        body: 'En ChatGPT, asegúrate de que Antwork está activado en Plugins. Un dot solo usa los plugins instalados y activados en tu cuenta.',
      },
      {
        title: 'Dale un trabajo a tu dot',
        body: 'Dile a tu dot qué hacer y cuándo, como un lote semanal de borradores. Gestiona los horarios en su pestaña Programado.',
      },
    ],
    recurringEyebrow: 'Trabajos recurrentes',
    recurringTitle: 'Tres trabajos para tu dot',
    recurringSub: 'Instrucciones normales. Tu dot elige las herramientas de Antwork cada vez que se ejecuta.',
    jobs: [
      {
        when: 'Cada lunes',
        title: 'Una semana de borradores, en cola',
        body: 'Tu dot mira qué funcionó, redacta la semana con la voz de cada cuenta y, cuando lo apruebas, coloca cada publicación en la siguiente franja libre.',
        prompt:
          'Cada lunes a las 9:00, redacta tres publicaciones de LinkedIn y tres de X para esta semana a partir de mi último artículo del blog, con la voz habitual de cada cuenta. Enséñame los borradores y, cuando los apruebe, prográmalos en mis próximas franjas libres.',
      },
      {
        when: 'Cada mañana',
        title: 'Publicaciones fallidas, a tiempo',
        body: 'Una revisión rápida de lo que no se publicó durante la noche, con el motivo y lo que necesita de ti.',
        prompt:
          'Cada mañana a las 8:00, revisa en Antwork las publicaciones que fallaron desde ayer. Dime por qué falló cada una y qué tengo que hacer. No reintentes nada sin preguntarme.',
      },
      {
        when: 'Cada viernes',
        title: 'La semana, en un mensaje',
        body: 'Cómo fue la semana frente a la anterior, la mejor y la peor publicación y qué tenían en común, y las horas en que tu audiencia responde más.',
        prompt:
          'Cada viernes a las 17:00, usa Antwork para comparar las publicaciones de esta semana con las de la anterior. Dime la mejor y la peor, qué tenían en común las mejores y cuándo debería publicar la semana que viene.',
      },
    ],
    approvalsEyebrow: 'Aprobaciones',
    approvalsTitle: 'Qué te pregunta tu dot antes de actuar',
    approvalsSub: 'Deciden dos capas: las reglas de tu dot en ChatGPT y lo que exige el propio Antwork.',
    guards: [
      {
        title: 'Las reglas personalizadas de tu dot',
        body: 'Elige cómo trata tu dot a Antwork: actuar sin preguntar, actuar cuando lo digas, preguntar antes o pasarte el paso a ti. "Preguntar antes" es un buen comienzo mientras ves qué redacta.',
      },
      {
        title: 'Los borradores nunca se publican solos',
        body: 'Antwork guarda un borrador como borrador. Programar y publicar son pasos aparte, y pedirle a tu dot que redacte no le da permiso para enviar.',
      },
      {
        title: 'TikTok te pregunta a ti',
        body: 'Los ajustes de audiencia e interacción de TikTok los confirmas tú en cada publicación. Tu dot te pregunta una vez, "¿publico con tus ajustes de siempre?", y un sí los aplica.',
      },
      {
        title: 'Tus límites se respetan',
        body: 'Publicaciones por día, el intervalo entre publicaciones y tus franjas se configuran por cuenta en Antwork. Un trabajo programado no puede saltárselos, y los borradores que repiten una publicación reciente se señalan.',
      },
    ],
    copy: 'Copiar',
    copied: 'Copiado',
    faqEyebrow: 'Preguntas',
    faqTitle: 'Antwork en OpenAI dots, resuelto',
    faq: (n: number) => [
      {
        question: '¿Qué es un dot de OpenAI?',
        answer:
          'Los dots son asistentes proactivos dentro de ChatGPT que OpenAI lanzó el 29 de septiembre de 2026. Un dot sigue trabajando en una tarea entre conversaciones y puede ejecutarse con horario, usando los plugins que tengas instalados en ChatGPT.',
      },
      {
        question: '¿Qué planes de ChatGPT incluyen dots?',
        answer:
          'OpenAI está desplegando los dots en Pro y Business Premium, y empezando en Enterprise, donde un administrador los activa (Edu y Healthcare funcionan igual). No están en Free, Go ni Plus en el lanzamiento. Antwork es gratis para 2 cuentas sociales con cualquier plan.',
      },
      {
        question: '¿Tengo que configurar Antwork otra vez para mi dot?',
        answer:
          'No. Un dot usa los plugins ya instalados y activados en tu cuenta de ChatGPT. Si Antwork funciona en tus chats de ChatGPT, comprueba que está activado en Plugins y tu dot podrá usarlo.',
      },
      {
        question: '¿Puedo conectar Antwork a un dot con una URL de servidor?',
        answer:
          'Usa el plugin. OpenAI documenta que los dots usan los plugins instalados y no dice que un conector añadido por URL en modo desarrollador llegue a un dot. Antwork es un plugin oficial, así que no hay nada que pegar.',
      },
      {
        question: '¿En qué redes puede publicar mi dot?',
        answer: `En las ${n} que admite Antwork: Instagram, TikTok, LinkedIn, YouTube, X, Facebook, Threads, Pinterest, Bluesky, Discord, Mastodon y canales de Telegram.`,
      },
      {
        question: '¿Publicará mi dot sin preguntarme?',
        answer:
          'Redactar nunca publica en Antwork, y los dots están pensados para preguntar antes de actuar en tus cuentas. Cuánto pregunta depende de las reglas personalizadas de tu dot; empieza con "preguntar antes" y suéltalo cuando te fíes de los borradores.',
      },
      {
        question: '¿Cómo llegan las imágenes y los vídeos a las publicaciones?',
        answer:
          'Cada borrador vuelve con un enlace a él en Antwork, incluido uno que abre el selector de archivos, y los archivos de tu conversación de ChatGPT se pueden adjuntar directamente. Instagram, TikTok, YouTube y Pinterest necesitan una imagen o un vídeo para poder publicar.',
      },
    ],
    linkChatGPT: 'Antwork en los chats de ChatGPT',
    linkIndex: 'Todas las apps de IA que funcionan con Antwork',
    linkSocials: 'Reglas de publicación por red',
    linkDocs: 'Documentación del servidor MCP',
    ctaTitle: 'Deja que tu dot publique por ti',
    ctaBody: 'Instala Antwork en ChatGPT una vez y dale a tu dot su primer trabajo recurrente.',
    proof: {
      host: 'ChatGPT · tu dot · lunes 9:00',
      ask: 'Trabajo semanal: redacta las publicaciones de LinkedIn y X de esta semana a partir de mi último artículo.',
      reply: 'Tus mejores publicaciones de la semana pasada fueron consejos cortos y prácticos. Dos borradores en ese estilo:',
      drafts: [
        ['LinkedIn', 'Tres cosas que cambiamos tras un mes de llamadas con clientes, y la que deshicimos.'],
        ['X', 'Dejamos el onboarding en una sola pantalla. Los registros no bajaron. Esto es lo que quitamos.'],
      ] as [string, string][],
      links: ['Abrir los borradores en Antwork'],
      confirm: 'Aprobados. Ponlos en mis próximas franjas.',
      done: 'Programados: LinkedIn el martes a las 9:00 y X el miércoles a las 12:30, tus próximas franjas libres.',
    },
  },
}
