/**
 * Copy for the `/socials` hub, as designed in antwork.pen ("Page - Socials
 * (hub) v3"). Same rules as `socials-content.ts`: every number is a token
 * filled from code, no reach or time-saved claims, and the AI helps rather
 * than "writes for you".
 *
 * Aimed at the generic searches, from DataForSEO on 2026-10-07 (US, monthly):
 * "social media scheduling tool" 2.9K, "schedule social media posts" 1.6K,
 * "free social media scheduler" 1.3K, "post to all social media at once" 210;
 * in AI search "social media scheduler" 522 and "best social media scheduler"
 * 193. Queries naming AI or ChatGPT are near zero, so working inside your AI
 * is the difference the page sells, not the term it leads with.
 */
import type { FaqItem, L, SocialSlug } from './socials-content'

/** One row of the platform directory, in the order the grid shows them. */
export type PostToAccount = { name: string; avatar: string; kind: 'person' | 'company'; platform: string; sub: L; on: boolean }

export const HUB_PLATFORMS: { slug: SocialSlug; name: string; brand: string; line: L }[] = [
  { slug: 'linkedin', name: 'LinkedIn', brand: '#0A66C2', line: { en: 'Your profile and your company Page', es: 'Tu perfil y la página de tu empresa' } },
  { slug: 'instagram', name: 'Instagram', brand: '#E1306C', line: { en: 'Posts, Reels and Stories', es: 'Posts, Reels y Stories' } },
  { slug: 'x', name: 'X', brand: '#111111', line: { en: 'Tweets, a week at a time', es: 'Tuits, una semana de golpe' } },
  { slug: 'facebook', name: 'Facebook', brand: '#1877F2', line: { en: 'Posts to your Facebook Page', es: 'Posts en tu página de Facebook' } },
  { slug: 'tiktok', name: 'TikTok', brand: '#111111', line: { en: 'Videos or photos, with your own privacy choices', es: 'Vídeos o fotos, con la privacidad que tú elijas' } },
  { slug: 'youtube', name: 'YouTube', brand: '#FF0000', line: { en: 'Videos and Shorts', es: 'Vídeos y Shorts' } },
  { slug: 'threads', name: 'Threads', brand: '#111111', line: { en: 'Text posts, on your schedule', es: 'Posts de texto, cuando tú digas' } },
  { slug: 'pinterest', name: 'Pinterest', brand: '#E60023', line: { en: 'Pins, straight to your boards', es: 'Pines, directos a tus tableros' } },
  { slug: 'bluesky', name: 'Bluesky', brand: '#1185FE', line: { en: 'Short posts, counted as you see them', es: 'Posts cortos, contados como se ven' } },
  { slug: 'mastodon', name: 'Mastodon', brand: '#6364FF', line: { en: 'Your account, on any server', es: 'Tu cuenta, en cualquier servidor' } },
  { slug: 'discord', name: 'Discord', brand: '#5865F2', line: { en: 'Announcements to a channel', es: 'Anuncios en un canal' } },
  { slug: 'telegram', name: 'Telegram', brand: '#26A5E4', line: { en: 'Posts to a channel you run', es: 'Posts en un canal que administras' } },
  { slug: 'google_business', name: 'Google Business Profile', brand: '#4285F4', line: { en: 'Updates to the locations you pick', es: 'Novedades en las ubicaciones que elijas' } },
  { slug: 'slack', name: 'Slack', brand: '#4A154B', line: { en: 'Messages to the channel you pick, as you', es: 'Mensajes en el canal que elijas, como tú' } },
]

/** The posts in the hero's week board. Examples, not data. */
export const HUB_WEEK: { day: L; posts: { brand: string; time: string; text: L }[] }[] = [
  {
    day: { en: 'Mon', es: 'Lun' },
    posts: [
      { brand: '#0A66C2', time: '9:00', text: { en: 'Pricing is live', es: 'Ya hay precios nuevos' } },
      { brand: '#111111', time: '9:30', text: { en: 'New pricing, in one line', es: 'Los precios, en una línea' } },
    ],
  },
  { day: { en: 'Tue', es: 'Mar' }, posts: [{ brand: '#E1306C', time: '18:00', text: { en: 'Redesign, behind the scenes', es: 'El rediseño, entre bastidores' } }] },
  {
    day: { en: 'Wed', es: 'Mié' },
    posts: [
      { brand: '#111111', time: '19:00', text: { en: 'Build log, day 3', es: 'Diario de obra, día 3' } },
      { brand: '#1877F2', time: '12:00', text: { en: 'Beta testers wanted', es: 'Buscamos beta testers' } },
    ],
  },
  { day: { en: 'Thu', es: 'Jue' }, posts: [{ brand: '#FF0000', time: '17:00', text: { en: 'Calendar walkthrough', es: 'Tour por el calendario' } }] },
  {
    day: { en: 'Fri', es: 'Vie' },
    posts: [
      { brand: '#111111', time: '10:00', text: { en: 'What I would change', es: 'Qué cambiaría' } },
      { brand: '#E60023', time: '20:00', text: { en: 'Desk setup board', es: 'Tablero del escritorio' } },
    ],
  },
]

export const HUB = {
  meta: {
    title: { en: 'Free Social Media Scheduler for ChatGPT & Claude | Antwork', es: 'Programador de redes sociales gratis para ChatGPT y Claude | Antwork' },
    description: {
      en: 'Schedule posts to {networks} networks, from LinkedIn and Instagram to Bluesky and Telegram, from ChatGPT or Claude. A draft per account, you approve each one. Free for {free} accounts.',
      es: 'Programa posts en {networks} redes, de LinkedIn e Instagram a Bluesky y Telegram, desde ChatGPT o Claude. Un borrador por cuenta y tú apruebas cada uno. Gratis para {free} cuentas.',
    },
  },
  crumb: { en: 'Socials', es: 'Redes sociales' },
  pill: { en: 'Social media scheduler', es: 'Programador de redes sociales' },
  h1: { en: 'The free social media scheduler that works inside ChatGPT and Claude.', es: 'El programador de redes sociales gratis que funciona dentro de ChatGPT y Claude.' },
  lede: {
    en: 'Tell your AI what is coming up this week. It drafts a version for each of your accounts, starting from their recent posts. You approve, and LinkedIn, Instagram, X, Facebook, TikTok, YouTube, Threads, Pinterest, Bluesky, Mastodon, Discord, Telegram, Google Business Profile and Slack go out on schedule.',
    es: 'Cuéntale a tu IA qué tienes esta semana. Prepara una versión para cada una de tus cuentas, partiendo de sus últimos posts. Tú apruebas y LinkedIn, Instagram, X, Facebook, TikTok, YouTube, Threads, Pinterest, Bluesky, Mastodon, Discord, Telegram, Google Business Profile y Slack salen a su hora.',
  },
  chatFrom: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
  chat: {
    en: 'Plan next week: the pricing launch on LinkedIn and X, the redesign clip on Instagram and TikTok.',
    es: 'Planifica la semana que viene: el lanzamiento de precios en LinkedIn y X, el clip del rediseño en Instagram y TikTok.',
  },
  boardTitle: { en: 'Next week', es: 'La semana que viene' },
  boardMeta: { en: '7 posts · 7 accounts', es: '7 posts · 7 cuentas' },
  toast: { en: 'You approved 7 posts', es: 'Has aprobado 7 posts' },
  directory: {
    kicker: { en: 'Platform pages', es: 'Páginas por plataforma' },
    title: { en: 'Pick where you post.', es: 'Elige dónde publicas.' },
    body: {
      en: 'Every platform has its own page: what you can schedule there, how it works from your AI, and the questions people ask before they connect.',
      es: 'Cada plataforma tiene su página: qué puedes programar, cómo funciona desde tu IA y lo que la gente pregunta antes de conectarla.',
    },
  },
  problem: {
    statement: { en: '{networks} apps, {networks} upload screens, and one of you.', es: '{networks} apps, {networks} pantallas de subida y una sola persona.' },
    lines: [
      { en: 'The same launch, rewritten by hand for every network.', es: 'El mismo lanzamiento, reescrito a mano para cada red.' },
      { en: 'Copying drafts out of ChatGPT, one tab at a time.', es: 'Copiar borradores de ChatGPT, pestaña a pestaña.' },
      { en: 'A plan for the month that turns into one post on Monday.', es: 'Un plan para todo el mes que acaba en un post el lunes.' },
    ] as L[],
    turn: {
      en: 'Antwork turns one conversation with your AI into a week across every account.',
      es: 'Antwork convierte una conversación con tu IA en una semana en todas tus cuentas.',
    },
  },
  how: {
    msg: { en: 'Plan next week from our changelog for LinkedIn, X and Instagram.', es: 'Planifica la semana que viene con nuestro changelog para LinkedIn, X e Instagram.' },
    draft: {
      en: 'We rebuilt pricing this week. Two plans now, and the free one has no end date…',
      es: 'Esta semana rehicimos los precios. Ahora hay dos planes, y el gratis no caduca…',
    },
    steps: [
      {
        title: { en: 'Tell your AI what is coming up', es: 'Cuéntale a tu IA qué viene' },
        body: { en: 'A launch, a lesson, a hire. One message in ChatGPT or Claude is enough to start.', es: 'Un lanzamiento, una lección, un fichaje. Basta con un mensaje en ChatGPT o Claude.' },
      },
      {
        title: { en: 'Edit what you want, approve the rest', es: 'Edita lo que quieras y aprueba el resto' },
        body: {
          en: "Drafts start from each account's recent posts, so they sound like you. A post goes out when you ask, or on a schedule you set up.",
          es: 'Los borradores parten de los últimos posts de cada cuenta, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.',
        },
      },
      {
        title: { en: 'It posts on schedule', es: 'Se publica a su hora' },
        body: {
          en: 'Pick the times, up to {days} days ahead, or let your AI spread the week. Posts go out from our servers, even with your laptop closed.',
          es: 'Elige las horas, hasta {days} días vista, o deja que tu IA reparta la semana. Se publica desde nuestros servidores, aunque cierres el portátil.',
        },
      },
    ],
  },
  voice: {
    kicker: { en: 'A version per account', es: 'Una versión por cuenta' },
    title: { en: 'One idea, written the way each account already posts.', es: 'Una idea, escrita como ya publica cada cuenta.' },
    body: {
      en: "Before it writes, your AI reads each account's recent posts. Your LinkedIn draft runs long, your X draft fits the limit. Never one caption pasted everywhere.",
      es: 'Antes de escribir, tu IA lee los últimos posts de cada cuenta. El borrador de LinkedIn va largo y el de X cabe en el límite. Nunca el mismo texto pegado en todas partes.',
    },
    bullet: { en: "Drafts start from each account's own recent posts", es: 'Los borradores parten de los posts de cada cuenta' },
    firstLabel: { en: 'LinkedIn draft', es: 'Borrador de LinkedIn' },
    first: {
      en: 'We rebuilt pricing this week. Four plans now, and the free one has no end date. Here is why.',
      es: 'Esta semana rehicimos los precios. Ahora hay cuatro planes, y el gratis no caduca. Te cuento por qué.',
    },
    secondLabel: { en: 'X draft', es: 'Borrador de X' },
    second: {
      en: 'New pricing in one line: free to start, ${builderPrice} a month for Pro.',
      es: 'Los precios nuevos en una línea: empezar es gratis y Pro cuesta {builderPrice} $ al mes.',
    },
  },
  fanout: {
    kicker: { en: 'All at once', es: 'Todo de una vez' },
    title: { en: 'Post to all your accounts from one message.', es: 'Publica en todas tus cuentas con un solo mensaje.' },
    body: {
      en: 'Ask once and Antwork creates a separate post for every account you pick, each with its own time on one calendar. If one account needs reconnecting, the others still go out.',
      es: 'Pídelo una vez y Antwork crea un post distinto para cada cuenta que elijas, cada uno con su hora en un mismo calendario. Si una cuenta hay que reconectarla, las demás salen igual.',
    },
    bullets: [
      { en: 'Each account is scheduled on its own', es: 'Cada cuenta se programa por separado' },
      { en: 'One calendar for every account', es: 'Un calendario para todas las cuentas' },
    ] as L[],
    // The link to /socials/all-at-once, which is English only.
    howTo: 'How to post on all social media at once',
    // A made-up founder and her studio, so the card reads like a real
    // workspace: one person and one company, on different platforms, picked
    // per account. The names are fiction; the platforms and account kinds are
    // the ones Antwork actually connects. The avatars are AI-generated (the
    // `Landing — Post To avatars` frame in antwork.pen), never stock photos:
    // a stock face is a real person, and this card would give them a made-up
    // name.
    accounts: [
      { name: 'Maya Ortega', avatar: '/landing/post-to/maya-ortega.jpg', kind: 'person', platform: 'linkedin', sub: { en: 'LinkedIn · Personal profile', es: 'LinkedIn · Perfil personal' }, on: true },
      { name: 'Northbeam Studio', avatar: '/landing/post-to/northbeam-studio.jpg', kind: 'company', platform: 'linkedin', sub: { en: 'LinkedIn · Company page', es: 'LinkedIn · Página de empresa' }, on: true },
      { name: 'Northbeam Studio', avatar: '/landing/post-to/northbeam-studio.jpg', kind: 'company', platform: 'instagram', sub: { en: 'Instagram · @northbeam.studio', es: 'Instagram · @northbeam.studio' }, on: true },
      { name: 'Northbeam Studio', avatar: '/landing/post-to/northbeam-studio.jpg', kind: 'company', platform: 'x', sub: { en: 'X · @northbeamhq', es: 'X · @northbeamhq' }, on: false },
      { name: 'Northbeam Studio', avatar: '/landing/post-to/northbeam-studio.jpg', kind: 'company', platform: 'tiktok', sub: { en: 'TikTok · @northbeam', es: 'TikTok · @northbeam' }, on: false },
    ] as PostToAccount[],
    // The Facebook page's spotlight is about every Page you manage, with
    // Instagram and LinkedIn on the same calendar, so its card leads with the
    // studio's Page and has no account the section does not mention.
    facebookAccounts: [
      { name: 'Northbeam Studio', avatar: '/landing/post-to/northbeam-studio.jpg', kind: 'company', platform: 'facebook', sub: { en: 'Facebook · Page', es: 'Facebook · Página' }, on: true },
      { name: 'Northbeam Studio', avatar: '/landing/post-to/northbeam-studio.jpg', kind: 'company', platform: 'instagram', sub: { en: 'Instagram · @northbeam.studio', es: 'Instagram · @northbeam.studio' }, on: true },
      { name: 'Northbeam Studio', avatar: '/landing/post-to/northbeam-studio.jpg', kind: 'company', platform: 'linkedin', sub: { en: 'LinkedIn · Company page', es: 'LinkedIn · Página de empresa' }, on: false },
      { name: 'Maya Ortega', avatar: '/landing/post-to/maya-ortega.jpg', kind: 'person', platform: 'linkedin', sub: { en: 'LinkedIn · Personal profile', es: 'LinkedIn · Perfil personal' }, on: false },
    ] as PostToAccount[],
  },
  compare: {
    line: {
      en: 'Comparing schedulers? We keep Buffer and Hootsuite alternatives side by side, with every price linked to its source.',
      es: '¿Comparando programadores? Tenemos las alternativas a Buffer y Hootsuite lado a lado, con cada precio enlazado a su fuente.',
    },
    links: [
      { href: '/compare/buffer-alternatives', label: { en: 'Buffer alternatives', es: 'Alternativas a Buffer' } },
      { href: '/compare/hootsuite-alternatives', label: { en: 'Hootsuite alternatives', es: 'Alternativas a Hootsuite' } },
    ],
  },
  offer: { en: 'Start with any {free} accounts. Move to Pro when you post more.', es: 'Empieza con {free} cuentas cualquiera. Pásate a Pro cuando publiques más.' },
  faqTitle: { en: 'Social media scheduling, answered', es: 'Programar redes sociales, respondido' },
  faq: [
    {
      q: { en: 'What is a social media scheduler?', es: '¿Qué es un programador de redes sociales?' },
      a: {
        en: 'A tool that holds your posts and publishes each one to its network at the time you pick, so a week of posting takes one sitting. Antwork does it from ChatGPT or Claude, or from its own composer.',
        es: 'Una herramienta que guarda tus posts y publica cada uno en su red a la hora que elijas, así una semana de publicaciones se prepara de una sentada. Antwork lo hace desde ChatGPT o Claude, o desde su propio editor.',
      },
    },
    {
      q: { en: 'Is there a free social media scheduler?', es: '¿Hay algún programador de redes sociales gratis?' },
      a: {
        en: 'Antwork\'s Free plan covers {free} connected accounts on any of its {networks} platforms and {posts} posts a month, with no card. Pro is ${builderPrice} a month for {builder} accounts and unlimited posts. Most networks also have a free scheduler of their own, one platform at a time.',
        es: 'El plan Free de Antwork incluye {free} cuentas conectadas en cualquiera de sus {networks} plataformas y {posts} posts al mes, sin tarjeta. Pro cuesta {builderPrice} $ al mes, con {builder} cuentas y posts ilimitados. La mayoría de redes tienen además su propio programador gratis, de una en una.',
      },
    },
    {
      q: { en: 'Can I post to all my social media accounts at once?', es: '¿Puedo publicar en todas mis redes a la vez?' },
      a: {
        en: 'Yes. Pick the accounts and Antwork creates one post per account, each with its own text and time. If one account fails, for example because its login expired, the others still publish.',
        es: 'Sí. Eliges las cuentas y Antwork crea un post por cuenta, cada uno con su texto y su hora. Si una falla, por ejemplo porque caducó su sesión, las demás se publican igual.',
      },
    },
    {
      q: { en: 'Which networks can I schedule to?', es: '¿En qué redes puedo programar?' },
      a: {
        en: 'LinkedIn (profiles and company Pages), Instagram, X, Facebook Pages, TikTok, YouTube, Threads, Pinterest, Bluesky, Mastodon, Discord channels, Telegram channels and Google Business Profile locations. Each has its own page above with what you can schedule there.',
        es: 'LinkedIn (perfiles y páginas de empresa), Instagram, X, páginas de Facebook, TikTok, YouTube, Threads, Pinterest, Bluesky, Mastodon, canales de Discord, canales de Telegram y ubicaciones de Google Business Profile. Cada una tiene su página arriba con lo que puedes programar.',
      },
    },
    {
      q: { en: 'Does Antwork write the posts for me?', es: '¿Antwork escribe los posts por mí?' },
      a: {
        en: 'Your AI helps with ideas and a first draft in the voice of your recent posts. You edit and approve; a post goes out when you ask, or on a schedule you set up.',
        es: 'Tu IA te ayuda con ideas y un primer borrador con el tono de tus últimos posts. Tú editas y apruebas; una publicación sale cuando tú lo pides, o según lo que dejes programado.',
      },
    },
  ] as FaqItem[],
  final: {
    headline: { en: 'Your next week of posts is one message away.', es: 'Tu próxima semana de posts está a un mensaje.' },
    sub: { en: 'Connect your accounts, tell your AI what is coming up, approve the week.', es: 'Conecta tus cuentas, cuéntale a tu IA qué viene y aprueba la semana.' },
  },
  scheduleFrom: { en: 'Schedule from your AI', es: 'Programa desde tu IA' },
}
