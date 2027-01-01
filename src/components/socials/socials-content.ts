/**
 * Copy for the fourteen `/socials/<platform>` landing pages.
 *
 * Every page has the same arc (hero → problem → how it works → two spotlights
 * → offer → FAQ → action), designed in antwork.pen as "Page - Socials
 * ({platform}) v3". What differs per platform was chosen from search data
 * pulled on 2026-10-07 (DataForSEO Google + AI search volume, the Google SERP
 * and what ChatGPT recommends), recorded on the "Socials v2 — template notes"
 * board in the same file.
 *
 * Bluesky, Discord, Mastodon and Telegram were added on 2026-10-26, written
 * against their publishers in src/lib/platforms/<platform>. Discord and
 * Telegram have no post fetcher and no metrics, so their pages never say the
 * AI reads your recent posts there: the example comes from the user.
 * Google Business Profile joined later on the same terms (no fetcher, no metrics), and so did
 * Slack: one
 * Slack workspace per account, the channel chosen per post, posted as the
 * person who connected it, and no fetcher or metrics either.
 *
 * Keys are platform keys. The URL segment is the key, except where
 * `SOCIAL_URL_SLUGS` says otherwise: build every `/socials/...` link with
 * `socialsPath()`.
 *
 * Rules this file keeps:
 * - Every claim about Antwork is something the product does today. Numbers
 *   that already live in code are tokens, filled in by `fill()`: {chars},
 *   {items}, {images}, {caption}, {imageSize}, {videoSize}, {videoCeiling}
 *   and {urlLength} from platform-rules.json, {free}, {posts}, {builder},
 *   {builderPrice} and {trial} from the plans (`PLAN_COPY_VARS`), {days} from
 *   MAX_SCHEDULE_DAYS, {capFree} and {capPaid} from DAILY_POST_CAPS. Do not
 *   type them.
 * - Every claim about another product or platform carries a `source`.
 * - No reach, engagement or time-saved claims, and the AI helps: it never
 *   "writes for you".
 *
 * Plain data with no imports, so the route can read the FAQ for its
 * structured data without pulling the template in.
 */

export type L = { en: string; es: string }

export type SceneKind = 'week' | 'grid' | 'uploads'
export type SpotlightKind =
  | 'accounts'
  | 'formats'
  | 'counting'
  | 'carousel'
  | 'boards'
  | 'settings'
  | 'audience'
  | 'facts'

export interface FaqItem {
  q: L
  a: L
  source?: { label: string; href: string }
}

export type FormatIcon = 'text' | 'images' | 'video' | 'document'

/**
 * A "what you can schedule" band, for the platform whose search intent is the
 * scheduler itself (LinkedIn, "linkedin post scheduler"). Every limit in it is
 * a token from platform-rules.json, and the prompt is one the MCP tools can
 * carry out as written.
 */
export interface FormatsBand {
  kicker: L
  title: L
  body: L
  items: { icon: FormatIcon; title: L; limit: L; body: L }[]
  prompt: { label: L; text: L; note: L }
  /** A free tool that fits the platform, linked by path. */
  tool: { kicker: L; title: L; body: L; label: L; href: string }
  after: { kicker: L; title: L; body: L }
}

/**
 * "Your AI vs a classic scheduler", for a page whose search is for a scheduler
 * (LinkedIn). The classic column describes the manual workflow, not another
 * product's features, so it needs no source. `links` are internal paths.
 */
export interface SchedulerCompare {
  kicker: L
  title: L
  body: L
  head: { task: L; classic: L; antwork: L }
  rows: { task: L; classic: L; antwork: L }[]
  links: { label: L; href: string }[]
}

/**
 * "How to schedule <platform> posts", answered right under the hero for the
 * pages whose search is the how-to itself (LinkedIn, "schedule linkedin
 * posts"; Instagram, "how to automate instagram posts"; X, "how to schedule
 * a tweet"). The answer is honest that the platform schedules natively; the
 * native steps carry their `source`, the Antwork steps are what the product
 * does today.
 */
export interface HowToBand {
  kicker: L
  title: L
  answer: L
  native: { title: L; steps: L[]; source: { label: string; href: string } }
  antwork: { title: L; steps: L[] }
}

export interface SocialContent {
  /** Brand colour for the platform's marks in the illustrations. */
  brand: string
  meta: { title: L; description: L }
  pill: L
  h1: L
  lede: L
  chat: { from: L; msg: L }
  scene: { kind: SceneKind; title: L; meta: L; items: [L, L, L]; toast: L }
  problem: { statement: L; lines: [L, L, L]; turn: L }
  how: {
    msg: L
    draft: L
    steps: [{ title: L; body: L }, { title: L; body: L }, { title: L; body: L }]
  }
  voice: { kicker: L; title: L; body: L; bullet: L; pastLabel: L; past: L; nextLabel: L; next: L }
  // `accounts` picks the "Post to" card's account set when kind is 'accounts'.
  // `card` and `rows` are the drawing for kind 'facts': a titled card of
  // label/value rows, every value a token or a product fact.
  spotlight: {
    kind: SpotlightKind
    kicker: L
    title: L
    body: L
    bullets: [L, L]
    accounts?: 'facebook'
    card?: L
    rows?: { label: L; value: L }[]
  }
  /**
   * A one-sentence pointer under the hero to the page a reader may have meant
   * instead. Telegram's: posting TO a channel is this page, driving Antwork
   * FROM a Telegram chat is `/automate/telegram`.
   */
  crossLink?: { line: L; href: string; label: L }
  howTo?: HowToBand
  formats?: FormatsBand
  scheduler?: SchedulerCompare
  compare?: { line: L; href: string; label: L }
  offer: L
  final: { headline: L; sub: L }
  faq: FaqItem[]
}

export type SocialSlug =
  | 'linkedin'
  | 'instagram'
  | 'x'
  | 'facebook'
  | 'tiktok'
  | 'youtube'
  | 'pinterest'
  | 'threads'
  | 'bluesky'
  | 'discord'
  | 'mastodon'
  | 'telegram'
  | 'google_business'
  | 'slack'

const STEP3_DEFAULT: { title: L; body: L } = {
  title: { en: 'It posts on schedule', es: 'Se publica a su hora' },
  body: {
    en: 'Pick the times, or let your AI spread the week. Posts go out from our servers, even with your laptop closed.',
    es: 'Elige las horas o deja que tu IA reparta la semana. Se publica desde nuestros servidores, aunque cierres el portátil.',
  },
}

const APPROVE_TITLE: L = { en: 'Edit what you want, approve the rest', es: 'Edita lo que quieras y aprueba el resto' }

const FREE_FAQ = (q: L, native?: L): FaqItem => ({
  q,
  a: {
    en: `${native ? native.en + ' ' : ''}Antwork's Free plan covers {free} connected accounts and {posts} posts a month, with no card; Pro is \${builderPrice} a month for {builder} accounts and unlimited posts.`,
    es: `${native ? native.es + ' ' : ''}El plan Free de Antwork incluye {free} cuentas conectadas y {posts} posts al mes, sin tarjeta; Pro cuesta {builderPrice} $ al mes, con {builder} cuentas y posts ilimitados.`,
  },
})

export const SOCIAL_CONTENT: Record<SocialSlug, SocialContent> = {
  linkedin: {
    brand: '#0A66C2',
    meta: {
      title: { en: 'LinkedIn Post Scheduler: Schedule LinkedIn Posts from Your AI | Antwork', es: 'Programar publicaciones en LinkedIn desde Claude o ChatGPT | Antwork' },
      description: {
        en: 'Schedule LinkedIn posts from Claude or ChatGPT: ask your AI to plan the week, approve each draft, and it goes out on your profile or Company Page. A LinkedIn post scheduler free for {free} accounts.',
        es: 'Programar publicaciones en LinkedIn desde tu IA: pide a Claude o ChatGPT que planifique la semana, aprueba cada borrador y sale en tu perfil o tu página de empresa. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'LinkedIn post scheduler', es: 'Programador de LinkedIn' },
    h1: { en: 'LinkedIn post scheduler: schedule LinkedIn posts from your AI.', es: 'Programar publicaciones en LinkedIn desde tu IA.' },
    lede: {
      en: 'Antwork is a LinkedIn post scheduler that works inside Claude or ChatGPT. To schedule LinkedIn posts, ask it to plan your week: it drafts from your recent posts, you approve each one, and they go out on your profile or Company Page while you get on with work.',
      es: 'Con Antwork, programar publicaciones en LinkedIn se hace desde Claude o ChatGPT. Pídele que planifique tu semana: redacta a partir de tus últimos posts, apruebas cada uno y salen en tu perfil o tu página de empresa mientras sigues con lo tuyo.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: {
        en: 'We launched pricing, had a great customer call and opened a design role. Plan next week on LinkedIn.',
        es: 'Lanzamos precios, tuvimos una gran llamada con un cliente y abrimos una vacante de diseño. Planifica la semana que viene en LinkedIn.',
      },
    },
    scene: {
      kind: 'week',
      title: { en: 'Next week', es: 'La semana que viene' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'Our new pricing page is live', es: 'Ya está la nueva página de precios' },
        { en: 'What one customer call taught us', es: 'Lo que nos enseñó una llamada con un cliente' },
        { en: 'We are hiring a designer', es: 'Buscamos diseñador' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Showing up on LinkedIn every week is the hard part. Most weeks, work gets in the way.', es: 'Aparecer en LinkedIn cada semana es lo difícil. Casi todas las semanas, el trabajo se cruza.' },
      lines: [
        { en: 'The post that has been sitting in your notes app since Tuesday.', es: 'El post que lleva en tus notas desde el martes.' },
        { en: 'The launch you shipped and never announced.', es: 'El lanzamiento que hiciste y nunca anunciaste.' },
        { en: 'Three posts one week, then nothing for a month.', es: 'Tres posts una semana y luego nada en un mes.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week that posts itself.', es: 'Antwork convierte una conversación con tu IA en una semana que se publica sola.' },
    },
    how: {
      msg: { en: 'Turn our changelog into three LinkedIn posts for next week.', es: 'Convierte nuestro changelog en tres posts de LinkedIn para la semana que viene.' },
      draft: { en: 'We rebuilt pricing this week. Two plans now, and the free one has no end date…', es: 'Esta semana rehicimos los precios. Ahora hay dos planes, y el gratis no caduca…' },
      steps: [
        { title: { en: 'Connect, then ask for the week', es: 'Conecta y pide la semana' }, body: { en: 'Add Antwork to Claude or ChatGPT and connect LinkedIn once. Then ask it to plan the week: a launch, a lesson, a hire.', es: 'Añade Antwork a Claude o ChatGPT y conecta LinkedIn una vez. Luego pídele que planifique la semana: un lanzamiento, una lección, una contratación.' } },
        { title: APPROVE_TITLE, body: { en: 'Drafts start from your recent LinkedIn posts, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los borradores parten de tus últimos posts de LinkedIn, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Drafts that read like your last posts, not like a chatbot.', es: 'Borradores que se leen como tus últimos posts, no como un chatbot.' },
      body: {
        en: 'Before it writes, your AI reads your recent LinkedIn posts: how you open, how long you go, how you sign off. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee tus últimos posts de LinkedIn: cómo empiezas, cuánto te extiendes, cómo cierras. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for your profile and for a company Page', es: 'Funciona con tu perfil y con una página de empresa' },
      pastLabel: { en: 'Your post, last month', es: 'Tu post, el mes pasado' },
      past: { en: 'Shipped something small this week that I am weirdly proud of. Here is the story.', es: 'Esta semana sacamos algo pequeño de lo que estoy rarísimamente orgulloso. Os cuento.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Rebuilt our pricing page this week and I am weirdly proud of it. Here is the story, in three lessons.', es: 'Esta semana rehicimos la página de precios y estoy rarísimamente orgulloso. Os lo cuento en tres lecciones.' },
    },
    spotlight: {
      kind: 'accounts',
      kicker: { en: 'One calendar', es: 'Un solo calendario' },
      title: { en: 'Your profile and your company Page, side by side.', es: 'Tu perfil y tu página de empresa, uno al lado del otro.' },
      body: {
        en: 'Send one idea to your personal profile and your company Page, each in its own voice. Instagram, X, TikTok, Facebook, Threads, YouTube, Pinterest, Bluesky, Mastodon, Discord, Telegram, Google Business Profile and Slack sit on the same calendar when you are ready.',
        es: 'Envía una idea a tu perfil personal y a tu página de empresa, cada uno con su voz. Instagram, X, TikTok, Facebook, Threads, YouTube, Pinterest, Bluesky, Mastodon, Discord, Telegram, Google Business Profile y Slack están en el mismo calendario cuando quieras.',
      },
      bullets: [
        { en: 'Each account gets its own version of the post', es: 'Cada cuenta recibe su propia versión del post' },
        { en: 'One calendar for every account', es: 'Un calendario para todas tus cuentas' },
      ],
    },
    howTo: {
      kicker: { en: 'How to schedule LinkedIn posts', es: 'Cómo programar publicaciones en LinkedIn' },
      title: { en: 'LinkedIn can schedule a post on its own. Here is what a scheduler adds.', es: 'LinkedIn ya programa posts por sí solo. Esto es lo que añade un programador.' },
      answer: {
        en: 'To schedule a LinkedIn post in LinkedIn itself, start a post, click the clock icon and pick a time between 10 minutes and 3 months ahead. That works one post at a time, written by you. A LinkedIn post scheduler like Antwork adds the rest: your AI drafts the week from your recent posts, your profile and Company Pages share one calendar, and a post goes out when you ask, or on a schedule you set up.',
        es: 'Para programar una publicación en el propio LinkedIn, empieza un post, pulsa el icono del reloj y elige una hora entre 10 minutos y 3 meses en adelante. Funciona post a post, y lo escribes tú. Un programador como Antwork añade lo demás: tu IA redacta la semana a partir de tus últimos posts, tu perfil y tus páginas de empresa comparten un calendario y una publicación sale cuando tú lo pides, o según lo que dejes programado.',
      },
      native: {
        title: { en: 'In LinkedIn', es: 'En LinkedIn' },
        steps: [
          { en: 'Click Start a post (Post on the mobile app) and write it.', es: 'Empieza una publicación, en el ordenador o en la app móvil, y escríbela.' },
          { en: 'Click the clock icon and choose a date and time, from 10 minutes to 3 months ahead.', es: 'Pulsa el icono del reloj y elige fecha y hora, de 10 minutos a 3 meses en adelante.' },
          { en: 'Click Next, then Schedule. Your scheduled posts are under the clock icon, in View all.', es: 'Confirma la programación. Tus posts programados aparecen en la lista que abre el icono del reloj.' },
        ],
        source: { label: 'LinkedIn Help', href: 'https://www.linkedin.com/help/linkedin/answer/a1347212' },
      },
      antwork: {
        title: { en: 'From Claude or ChatGPT, with Antwork', es: 'Desde Claude o ChatGPT, con Antwork' },
        steps: [
          { en: 'Add Antwork to your AI app and connect LinkedIn once, through LinkedIn\'s own sign-in.', es: 'Añade Antwork a tu app de IA y conecta LinkedIn una vez, con el inicio de sesión de LinkedIn.' },
          { en: 'Ask for the posts and the times in plain words. Drafts start from your recent LinkedIn posts.', es: 'Pide los posts y las horas con tus palabras. Los borradores parten de tus últimos posts de LinkedIn.' },
          { en: 'Approve each draft. It goes out on your profile or a Company Page you admin, up to {days} days ahead on Free, any time on a paid plan.', es: 'Aprueba cada borrador. Sale en tu perfil o en una página de empresa que administras, hasta con {days} días de antelación en Free, sin límite en un plan de pago.' },
        ],
      },
    },
    formats: {
      kicker: { en: 'What you can schedule', es: 'Qué puedes programar' },
      title: { en: 'Everything a LinkedIn post can carry, scheduled from the chat.', es: 'Todo lo que admite un post de LinkedIn, programado desde el chat.' },
      body: {
        en: 'Your AI attaches the file, Antwork checks it against LinkedIn\'s limits, and the post goes out on your profile or company Page at the time you picked.',
        es: 'Tu IA adjunta el archivo, Antwork lo comprueba con los límites de LinkedIn y el post sale en tu perfil o tu página de empresa a la hora que elegiste.',
      },
      items: [
        {
          icon: 'text',
          title: { en: 'Text post', es: 'Post de texto' },
          limit: { en: 'Up to {chars} characters', es: 'Hasta {chars} caracteres' },
          body: { en: 'Length is checked before a post is scheduled, so it does not fail at send time.', es: 'La longitud se revisa antes de programar, así que no falla al publicarse.' },
        },
        {
          icon: 'images',
          title: { en: 'Images', es: 'Imágenes' },
          limit: { en: 'Up to {images} per post', es: 'Hasta {images} por post' },
          body: { en: 'JPG, PNG or GIF, from the chat or your Antwork media library.', es: 'JPG, PNG o GIF, desde el chat o tu biblioteca de Antwork.' },
        },
        {
          icon: 'video',
          title: { en: 'Video', es: 'Vídeo' },
          limit: { en: 'One MP4 per post', es: 'Un MP4 por post' },
          body: { en: 'Uploaded to LinkedIn itself, so it plays in the feed.', es: 'Se sube a LinkedIn directamente, así que se reproduce en el feed.' },
        },
        {
          icon: 'document',
          title: { en: 'PDF document', es: 'Documento PDF' },
          limit: { en: 'One per post, up to {pdfSize}', es: 'Uno por post, hasta {pdfSize}' },
          body: { en: 'Shown as a document readers swipe through: the post people call a LinkedIn carousel.', es: 'Se muestra como un documento que se pasa deslizando: lo que la gente llama carrusel de LinkedIn.' },
        },
      ],
      prompt: {
        label: { en: 'Try it in Claude or ChatGPT', es: 'Pruébalo en Claude o ChatGPT' },
        text: {
          en: 'Draft three LinkedIn posts for my company Page about our pricing launch. Attach pricing.pdf to the second one and schedule them Tuesday, Wednesday and Thursday at 9:00.',
          es: 'Redacta tres posts de LinkedIn para mi página de empresa sobre el lanzamiento de precios. Adjunta precios.pdf al segundo y prográmalos el martes, el miércoles y el jueves a las 9:00.',
        },
        note: { en: 'It writes from your recent LinkedIn posts, shows you each draft, and schedules only what you approve.', es: 'Escribe a partir de tus últimos posts de LinkedIn, te enseña cada borrador y solo programa lo que apruebas.' },
      },
      tool: {
        kicker: { en: 'Free tool', es: 'Herramienta gratis' },
        title: { en: 'LinkedIn has no bold button.', es: 'LinkedIn no tiene botón de negrita.' },
        body: { en: 'Style a line in bold or italics and see where the post folds before you schedule it.', es: 'Pon una línea en negrita o cursiva y mira dónde se corta el post antes de programarlo.' },
        label: { en: 'Open the LinkedIn text formatter', es: 'Abrir el formateador de texto de LinkedIn' },
        href: '/tools/linkedin-text-formatter',
      },
      after: {
        kicker: { en: 'After it goes live', es: 'Cuando ya está publicado' },
        title: { en: 'Ask how it did, from the chat.', es: 'Pregunta qué tal ha ido, desde el chat.' },
        body: { en: 'Once a post is published, ask your AI for its impressions, reactions, comments and shares, and which posts did best.', es: 'Cuando el post ya está publicado, pide a tu IA sus impresiones, reacciones, comentarios y compartidos, y qué posts funcionaron mejor.' },
      },
    },
    scheduler: {
      kicker: { en: 'Your AI vs a classic scheduler', es: 'Tu IA frente a un programador clásico' },
      title: { en: 'The same LinkedIn week, without the second app.', es: 'La misma semana en LinkedIn, sin otra app más.' },
      body: {
        en: 'A classic LinkedIn scheduler is a dashboard you open to write, paste and pick slots. Here the scheduling happens in the chat where you already think out loud.',
        es: 'Un programador clásico de LinkedIn es un panel que abres para escribir, pegar y elegir huecos. Aquí se programa en el chat donde ya le das vueltas a las ideas.',
      },
      head: {
        task: { en: 'The job', es: 'La tarea' },
        classic: { en: 'In a classic scheduler', es: 'En un programador clásico' },
        antwork: { en: 'From your AI, with Antwork', es: 'Desde tu IA, con Antwork' },
      },
      rows: [
        {
          task: { en: 'Plan the week', es: 'Planificar la semana' },
          classic: { en: 'Open the dashboard and write each post in its composer, one at a time.', es: 'Abres el panel y escribes cada post en su editor, uno a uno.' },
          antwork: { en: 'One message: "plan next week on LinkedIn". You get the set of drafts back in the chat.', es: 'Un mensaje: "planifica la semana que viene en LinkedIn". Te devuelve todos los borradores en el chat.' },
        },
        {
          task: { en: 'Sound like you', es: 'Sonar a ti' },
          classic: { en: 'Draft in your AI, then copy and paste it across and fix the tone by hand.', es: 'Redactas en tu IA, lo copias y pegas, y arreglas el tono a mano.' },
          antwork: { en: 'Your AI reads your recent LinkedIn posts before it writes. You edit what you want.', es: 'Tu IA lee tus últimos posts de LinkedIn antes de escribir. Tú editas lo que quieras.' },
        },
        {
          task: { en: 'Profile and Company Page', es: 'Perfil y página de empresa' },
          classic: { en: 'Tick both accounts, then tailor the post for each one yourself.', es: 'Marcas las dos cuentas y adaptas tú el post a cada una.' },
          antwork: { en: 'Ask for both. Each account gets its own version, in its own voice.', es: 'Pide los dos. Cada cuenta recibe su propia versión, con su propia voz.' },
        },
        {
          task: { en: 'Pick the times', es: 'Elegir las horas' },
          classic: { en: 'Pick a slot for each post, or drop it into a queue.', es: 'Eliges un hueco para cada post o lo metes en una cola.' },
          antwork: { en: 'Say the days and times in plain words, up to {days} days ahead on Free, any time on a paid plan. The calendar is there to check.', es: 'Dices los días y las horas con tus palabras, hasta con {days} días en Free, sin límite en un plan de pago. El calendario está para revisarlo.' },
        },
        {
          task: { en: 'See how it did', es: 'Ver qué tal ha ido' },
          classic: { en: 'Open the analytics tab and read the charts.', es: 'Abres la pestaña de analítica y lees los gráficos.' },
          antwork: { en: 'Ask your AI which posts did best, then plan the next week from that.', es: 'Pregunta a tu IA qué posts funcionaron mejor y planifica la siguiente semana a partir de ahí.' },
        },
      ],
      links: [
        { label: { en: 'Every LinkedIn MCP server, compared', es: 'Todos los servidores MCP de LinkedIn, comparados' }, href: '/compare/linkedin-mcp-servers' },
        { label: { en: 'Schedule LinkedIn posts from Claude', es: 'Programar LinkedIn desde Claude' }, href: '/automate/claude/linkedin' },
        { label: { en: 'Schedule LinkedIn posts from ChatGPT', es: 'Programar LinkedIn desde ChatGPT' }, href: '/automate/chatgpt/linkedin' },
        { label: { en: 'LinkedIn text formatter', es: 'Formateador de texto para LinkedIn' }, href: '/tools/linkedin-text-formatter' },
      ],
    },
    compare: {
      line: { en: 'Using Buffer? Both connect to ChatGPT and Claude. With Antwork, drafts start from your own recent posts, and you approve each one in the chat.', es: '¿Usas Buffer? Los dos se conectan a ChatGPT y Claude. Con Antwork, los borradores parten de tus propios posts recientes y apruebas cada uno en el chat.' },
      href: '/compare/antwork-vs-buffer',
      label: { en: 'Antwork vs Buffer', es: 'Antwork vs Buffer' },
    },
    offer: { en: 'Start with your profile and your company Page. Move to Pro when you post more.', es: 'Empieza con tu perfil y tu página de empresa. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next LinkedIn week is one message away.', es: 'Tu próxima semana en LinkedIn está a un mensaje.' },
      sub: { en: 'Connect LinkedIn, tell your AI what happened, approve the week.', es: 'Conecta LinkedIn, cuéntale a tu IA qué ha pasado y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'How do I schedule a post on LinkedIn?', es: '¿Cómo programo un post en LinkedIn?' },
        a: {
          en: 'With Antwork: connect LinkedIn once, ask ChatGPT or Claude for the post (or write it in the composer), approve it and pick a time. On LinkedIn itself: start a post, click the clock icon and choose a date and time up to three months ahead.',
          es: 'Con Antwork: conecta LinkedIn una vez, pide el post a ChatGPT o Claude (o escríbelo en el editor), apruébalo y elige la hora. En el propio LinkedIn: empieza un post, pulsa el icono del reloj y elige fecha y hora hasta con tres meses de antelación.',
        },
        source: { label: 'LinkedIn Help', href: 'https://www.linkedin.com/help/linkedin/answer/a1347212' },
      },
      {
        q: { en: 'Can I schedule LinkedIn posts from ChatGPT or Claude?', es: '¿Puedo programar posts de LinkedIn desde ChatGPT o Claude?' },
        a: {
          en: 'Yes. Add Antwork to ChatGPT, Claude or another AI app that supports MCP connectors, then connect LinkedIn once. Ask for the posts and the times in plain words; your AI drafts them from your recent posts, and Antwork schedules each one you approve, up to {days} days ahead on Free, any time on a paid plan.',
          es: 'Sí. Añade Antwork a ChatGPT, Claude u otra app de IA compatible con conectores MCP y conecta LinkedIn una vez. Pide los posts y las horas con tus palabras; tu IA los redacta a partir de tus últimos posts y Antwork programa cada uno que apruebas, hasta con {days} días de antelación en Free, sin límite en un plan de pago.',
        },
      },
      {
        q: { en: 'Does it post to LinkedIn Company Pages?', es: '¿Publica en páginas de empresa de LinkedIn?' },
        a: { en: 'Yes, to any Company Page where you are an admin or content admin. It sits next to your personal profile when you choose where a post goes, and each one keeps its own voice.', es: 'Sí, en cualquier página de empresa donde seas administrador o administrador de contenido. Aparece junto a tu perfil personal cuando eliges dónde va un post, y cada una mantiene su propia voz.' },
      },
      {
        q: { en: 'Can I schedule posts for more than one LinkedIn account?', es: '¿Puedo programar posts en más de una cuenta de LinkedIn?' },
        a: {
          en: 'Yes. Each profile or Company Page you connect is its own account on the same calendar, and one request can send an idea to several of them with a different text for each. The Free plan covers {free} connected accounts.',
          es: 'Sí. Cada perfil o página de empresa que conectas es una cuenta propia en el mismo calendario, y una sola petición puede llevar una idea a varias con un texto distinto para cada una. El plan Free incluye {free} cuentas conectadas.',
        },
      },
      {
        q: { en: 'Does it use LinkedIn\'s official API?', es: '¿Usa la API oficial de LinkedIn?' },
        a: { en: 'Yes. You connect through LinkedIn\'s own sign-in and approve the access there, and posts go out through LinkedIn\'s official API. Antwork never asks for your LinkedIn password and does not drive a browser.', es: 'Sí. Te conectas con el inicio de sesión de LinkedIn y apruebas el acceso allí, y los posts salen por la API oficial de LinkedIn. Antwork nunca te pide la contraseña de LinkedIn ni maneja un navegador.' },
      },
      {
        q: { en: 'Can I schedule a PDF carousel on LinkedIn?', es: '¿Puedo programar un carrusel PDF en LinkedIn?' },
        a: {
          en: 'Yes. Attach one PDF, up to {pdfSize}, and LinkedIn shows it as a document readers swipe through, the format people call a LinkedIn carousel. A post with a PDF carries only the PDF.',
          es: 'Sí. Adjunta un PDF, de hasta {pdfSize}, y LinkedIn lo muestra como un documento que se pasa deslizando, el formato que la gente llama carrusel de LinkedIn. Un post con PDF lleva solo el PDF.',
        },
      },
      {
        q: { en: 'Why won\'t LinkedIn let me schedule a post?', es: '¿Por qué LinkedIn no me deja programar un post?' },
        a: {
          en: 'LinkedIn only accepts a time at least 10 minutes ahead (1 hour for a company Page) and at most three months out. A post over {chars} characters will not go through either; Antwork checks length and media before a post is scheduled.',
          es: 'LinkedIn solo acepta una hora con al menos 10 minutos de antelación (1 hora para una página de empresa) y como mucho tres meses. Un post de más de {chars} caracteres tampoco pasa; Antwork revisa la longitud y los archivos antes de programarlo.',
        },
        source: { label: 'LinkedIn Help', href: 'https://www.linkedin.com/help/linkedin/answer/a548192' },
      },
      {
        q: { en: 'Does it pick the best time to post?', es: '¿Elige la mejor hora para publicar?' },
        a: {
          en: 'You or your AI choose each time; there is no automatic queue. Once enough of your posts are in, Antwork\'s analytics show which weekday and time of day did best for you, and the free best-time guide covers LinkedIn in general.',
          es: 'La hora la eliges tú o tu IA; no hay cola automática. Cuando ya hay suficientes posts tuyos, la analítica de Antwork muestra qué día y franja horaria te funcionaron mejor, y la guía gratuita de mejores horas cubre LinkedIn en general.',
        },
      },
      {
        q: { en: 'Is it free?', es: '¿Es gratis?' },
        a: {
          en: 'LinkedIn\'s built-in scheduler is free. Antwork is free for {free} connected accounts, so your profile and one Company Page cost nothing, with no card to start.',
          es: 'El programador de LinkedIn es gratis. Antwork es gratis para {free} cuentas conectadas, así que tu perfil y una página de empresa no te cuestan nada, y no pide tarjeta para empezar.',
        },
      },
      {
        q: { en: 'Can I review a post before it goes out?', es: '¿Puedo revisar un post antes de que salga?' },
        a: { en: 'Yes. Every post starts as a draft, and it goes out when you ask, or on a schedule you set up. You can edit in the chat or open the draft in Antwork\'s composer, and change or cancel a scheduled post before its time.', es: 'Sí. Cada publicación empieza como borrador, y sale cuando tú lo pides, o según lo que dejes programado. Puedes editar en el chat o abrir el borrador en el editor de Antwork, y cambiar o cancelar un post programado antes de su hora.' },
      },
    ],
  },

  instagram: {
    brand: '#DD2A7B',
    meta: {
      title: { en: 'How to Automate Instagram Posts: Schedule Instagram Posts from AI | Antwork', es: 'Programar publicaciones de Instagram desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'How to automate Instagram posts: Instagram can schedule posts and Reels itself. Antwork lets ChatGPT or Claude draft posts, carousels, Reels and Stories from your recent captions, and you approve each one. Free for {free} accounts.',
        es: 'Programar publicaciones de Instagram, carruseles, Reels y Stories desde ChatGPT o Claude: los textos suenan a tus últimos posts y apruebas cada uno. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Instagram post scheduler', es: 'Programador de posts de Instagram' },
    h1: { en: 'Automate Instagram posts: schedule Instagram posts, Reels and Stories from your AI.', es: 'Programar publicaciones de Instagram desde ChatGPT o Claude.' },
    lede: {
      en: 'To automate Instagram posts with Antwork, tell ChatGPT or Claude what you are posting this week. It drafts captions that sound like your last ones, you tweak what you want, and you schedule Instagram posts, carousels, Reels and Stories that go out on time.',
      es: 'Programar publicaciones de Instagram ya no es ir post a post: cuéntale a ChatGPT o a Claude qué vas a subir esta semana. Te propone textos que suenan como los últimos tuyos, retocas lo que quieras y tus posts, carruseles, Reels y Stories salen a su hora.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Write captions for these three Reels and schedule them Monday, Wednesday and Friday at 6pm.', es: 'Escribe los textos de estos tres Reels y prográmalos el lunes, miércoles y viernes a las 18:00.' },
    },
    scene: {
      kind: 'grid',
      title: { en: 'yourbrand', es: 'tumarca' },
      meta: { en: 'Next 7 days · 3 scheduled', es: 'Próximos 7 días · 3 programados' },
      items: [
        { en: 'Fri 18:00', es: 'Vie 18:00' },
        { en: 'Wed 18:00', es: 'Mié 18:00' },
        { en: 'Mon 18:00', es: 'Lun 18:00' },
      ],
      toast: { en: 'You approved 3 Reels', es: 'Has aprobado 3 Reels' },
    },
    problem: {
      statement: { en: 'A steady Instagram feed takes more evenings than you have.', es: 'Un feed de Instagram constante pide más tardes de las que tienes.' },
      lines: [
        { en: 'The Reel that has been edited for a week and still has no caption.', es: 'El Reel que lleva una semana editado y sigue sin texto.' },
        { en: 'The carousel you meant to post during the launch.', es: 'El carrusel que ibas a publicar durante el lanzamiento.' },
        { en: 'The Story you remember once the event is already over.', es: 'La Story que recuerdas cuando el evento ya ha terminado.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week of posts that go out on their own.', es: 'Antwork convierte una conversación con tu IA en una semana de posts que salen solos.' },
    },
    how: {
      msg: { en: 'Write captions for my three new Reels. Keep them short, like my last ones.', es: 'Escribe los textos de mis tres Reels nuevos. Cortos, como los últimos.' },
      draft: { en: 'New drop on Friday. Three colours, one rule: wear it to the office, wear it out after. 🧡', es: 'Nueva colección el viernes. Tres colores, una regla: a la oficina y después de fiesta. 🧡' },
      steps: [
        { title: { en: 'Tell your AI what you are posting', es: 'Cuéntale a tu IA qué vas a publicar' }, body: { en: 'Share the photos or Reels and a line about each. ChatGPT or Claude takes it from there.', es: 'Comparte las fotos o los Reels y una línea sobre cada uno. ChatGPT o Claude se encarga del resto.' } },
        { title: APPROVE_TITLE, body: { en: 'Captions start from your recent Instagram posts, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los textos parten de tus últimos posts de Instagram, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Captions that read like your last posts, not like a chatbot.', es: 'Textos que se leen como tus últimos posts, no como un chatbot.' },
      body: {
        en: 'Before it writes, your AI reads your recent Instagram captions: how long they run, how you use emoji and hashtags, how you sign off. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee tus últimos textos de Instagram: cuánto duran, cómo usas emojis y hashtags, cómo cierras. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Business or Creator account you connect', es: 'Funciona con cada cuenta de Empresa o Creador que conectes' },
      pastLabel: { en: 'Your caption, last month', es: 'Tu texto, el mes pasado' },
      past: { en: 'Restocked the linen set. Same fit, two new colours. 🧡', es: 'Vuelve el conjunto de lino. Mismo corte, dos colores nuevos. 🧡' },
      nextLabel: { en: 'New caption', es: 'Nuevo texto' },
      next: { en: 'New drop on Friday. Three colours, one rule: wear it to the office, wear it out after. 🧡', es: 'Nueva colección el viernes. Tres colores, una regla: a la oficina y después de fiesta. 🧡' },
    },
    spotlight: {
      kind: 'formats',
      kicker: { en: 'Every format', es: 'Todos los formatos' },
      title: { en: 'Feed posts, carousels, Reels and Stories.', es: 'Posts, carruseles, Reels y Stories.' },
      body: {
        en: 'Carousels of up to {items} photos and videos, Reels that also show on your grid, and Stories at the time you pick. Tag people in photo posts.',
        es: 'Carruseles de hasta {items} fotos y vídeos, Reels que también aparecen en tu cuadrícula y Stories a la hora que elijas. Etiqueta a personas en los posts de fotos.',
      },
      bullets: [
        { en: 'One calendar with your other accounts', es: 'Un calendario con tus otras cuentas' },
        { en: 'Facebook, TikTok and LinkedIn when you are ready', es: 'Facebook, TikTok y LinkedIn cuando quieras' },
      ],
    },
    howTo: {
      kicker: { en: 'How to automate Instagram posts', es: 'Cómo automatizar publicaciones de Instagram' },
      title: { en: 'Instagram can schedule a post on its own. Here is what automating adds.', es: 'Instagram ya programa posts por sí solo. Esto es lo que añade automatizarlo.' },
      answer: {
        en: 'To schedule an Instagram post in Instagram itself, create a post or Reel, turn on Schedule this post under More options and pick a time up to 30 days ahead. A public account can schedule up to 25 posts a day that way, and Meta Business Suite schedules posts and stories too. Both work one post at a time, written by you. To automate Instagram posts, Antwork adds the rest: ChatGPT or Claude drafts the week from your recent captions, Stories and carousels come from the same chat, every Instagram account you connect shares one calendar, and a post goes out when you ask, or on a schedule you set up.',
        es: 'Para programar una publicación en el propio Instagram, crea un post o un Reel, activa Programar esta publicación en Más opciones y elige una hora hasta 30 días en adelante. Una cuenta pública puede programar así hasta 25 posts al día, y Meta Business Suite también programa posts e historias. Los dos funcionan post a post, y lo escribes tú. Para automatizar publicaciones de Instagram, Antwork añade lo demás: ChatGPT o Claude redacta la semana a partir de tus últimos textos, las Stories y los carruseles salen del mismo chat, todas las cuentas de Instagram que conectas comparten un calendario y una publicación sale cuando tú lo pides, o según lo que dejes programado.',
      },
      native: {
        title: { en: 'In Instagram', es: 'En Instagram' },
        steps: [
          { en: 'Tap Create, then Post or Reel, pick the photo or video and tap Next.', es: 'Toca Crear, luego Publicación o Reel, elige la foto o el vídeo y toca Siguiente.' },
          { en: 'Add the caption, tap More options and turn on Schedule this post (or reel). Pick a date and time, up to 30 days ahead.', es: 'Añade el texto, toca Más opciones y activa la programación de la publicación o del Reel. Elige fecha y hora, hasta 30 días en adelante.' },
          { en: 'Tap Done, Back, then Schedule. Your profile menu lists them under Scheduled content.', es: 'Toca Listo, vuelve atrás y toca Programar. El menú de tu perfil los muestra en Contenido programado.' },
        ],
        source: { label: 'Instagram Help', href: 'https://help.instagram.com/439971288310029/' },
      },
      antwork: {
        title: { en: 'From ChatGPT or Claude, with Antwork', es: 'Desde ChatGPT o Claude, con Antwork' },
        steps: [
          { en: 'Add Antwork to your AI app and connect each Instagram Business or Creator account once, through Instagram\'s own sign-in. No Facebook Page needed.', es: 'Añade Antwork a tu app de IA y conecta cada cuenta de Empresa o de Creador una vez, con el inicio de sesión de Instagram. No hace falta una página de Facebook.' },
          { en: 'Share the photos or videos and ask for the week in plain words. Captions start from that account\'s recent Instagram posts.', es: 'Comparte las fotos o los vídeos y pide la semana con tus palabras. Los textos parten de los últimos posts de esa cuenta de Instagram.' },
          { en: 'Approve each one as a post, carousel, Reel or Story. It goes out at the time you picked, up to {days} days ahead on Free, any time on a paid plan, even with your laptop closed.', es: 'Aprueba cada uno como post, carrusel, Reel o Story. Sale a la hora que elegiste, hasta con {days} días de antelación en Free, sin límite en un plan de pago, aunque cierres el portátil.' },
        ],
      },
    },
    compare: {
      line: { en: 'Using Buffer? Both connect to ChatGPT and Claude. With Antwork, captions start from your own recent posts, and you approve each one in the chat.', es: '¿Usas Buffer? Los dos se conectan a ChatGPT y Claude. Con Antwork, los textos parten de tus propios posts recientes y apruebas cada uno en el chat.' },
      href: '/compare/antwork-vs-buffer',
      label: { en: 'Antwork vs Buffer', es: 'Antwork vs Buffer' },
    },
    offer: { en: 'Start with Instagram and one more account. Move to Pro when you post more.', es: 'Empieza con Instagram y una cuenta más. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next Instagram week is one message away.', es: 'Tu próxima semana en Instagram está a un mensaje.' },
      sub: { en: 'Connect Instagram, tell your AI what you are posting, approve the week.', es: 'Conecta Instagram, cuéntale a tu IA qué vas a publicar y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule Instagram posts?', es: '¿Se pueden programar publicaciones en Instagram?' },
        a: {
          en: 'Yes. A public Instagram account can schedule photos, carousels and Reels in the Instagram app, up to 30 days ahead. Antwork schedules feed posts, carousels, Reels and Stories, drafted from ChatGPT or Claude, next to your other accounts.',
          es: 'Sí. Una cuenta pública de Instagram puede programar fotos, carruseles y Reels en la app de Instagram, hasta 30 días en adelante. Antwork programa publicaciones, carruseles, Reels y Stories desde ChatGPT, Claude o la web en el ordenador, junto a tus otras cuentas.',
        },
        source: { label: 'Instagram Help', href: 'https://help.instagram.com/439971288310029/' },
      },
      {
        q: { en: 'Do I need a business account?', es: '¿Necesito una cuenta de empresa?' },
        a: { en: 'Instagram only lets apps publish to professional accounts, Business or Creator. Switching an account to Creator is free and done in Instagram\'s own settings.', es: 'Instagram solo deja publicar desde apps en cuentas profesionales, de Empresa o de Creador. Pasar una cuenta a Creador es gratis y se hace en los ajustes de Instagram.' },
      },
      {
        q: { en: 'Can I schedule Instagram Stories?', es: '¿Puedo programar Stories de Instagram?' },
        a: {
          en: 'Yes. Instagram\'s in-app scheduler covers posts, carousels and Reels; Meta Business Suite and Antwork also schedule stories. In Antwork, choose Story instead of a feed post, add the photo or video, and pick a time.',
          es: 'Sí. El programador de la app de Instagram cubre posts, carruseles y Reels; Meta Business Suite y Antwork también programan historias. En Antwork, elige Story en lugar de post, añade la foto o el vídeo y elige la hora.',
        },
        source: { label: 'Meta Business Help Center', href: 'https://www.facebook.com/business/help/609176706604372' },
      },
      {
        q: { en: 'How many Instagram posts can I schedule?', es: '¿Cuántas publicaciones de Instagram puedo programar?' },
        a: {
          en: 'In the Instagram app, up to 25 posts a day, up to 30 days ahead. With Antwork, each Instagram account can publish up to {capFree} posts in any 24 hours, scheduled up to {days} days ahead on Free, any time on a paid plan.',
          es: 'En la app de Instagram, hasta 25 publicaciones al día y hasta 30 días en adelante. Con Antwork, cada cuenta de Instagram puede publicar hasta {capFree} posts en 24 horas, programados hasta con {days} días de antelación en Free, sin límite en un plan de pago.',
        },
        source: { label: 'Instagram Help', href: 'https://help.instagram.com/439971288310029/' },
      },
      {
        q: { en: 'Can I automate posts for more than one Instagram account?', es: '¿Puedo automatizar publicaciones en más de una cuenta de Instagram?' },
        a: {
          en: 'Yes. Each Instagram account you connect is its own account on the same calendar, and one request can send an idea to several of them with a different caption for each, drafted from that account\'s own recent posts. The Free plan covers {free} connected accounts.',
          es: 'Sí. Cada cuenta de Instagram que conectas es una cuenta propia en el mismo calendario, y una sola petición puede llevar una idea a varias con un texto distinto para cada una, a partir de los posts recientes de esa cuenta. El plan Free incluye {free} cuentas conectadas.',
        },
      },
      {
        q: { en: 'Is it safe to automate Instagram posts?', es: '¿Es seguro automatizar publicaciones de Instagram?' },
        a: {
          en: 'Antwork publishes through Instagram\'s official API, after you approve the access on Instagram\'s own sign-in. It never asks for your Instagram password, does not drive a browser, and publishes nothing you have not approved.',
          es: 'Antwork publica por la API oficial de Instagram, después de que apruebes el acceso en el inicio de sesión de Instagram. Nunca te pide la contraseña de Instagram, no maneja un navegador y no publica nada que no hayas aprobado.',
        },
      },
      {
        q: { en: 'Can I use trending audio on a scheduled Reel?', es: '¿Puedo usar audio en tendencia en un Reel programado?' },
        a: { en: 'Antwork publishes your video with the audio it already has. To use a sound from Instagram\'s library, or to add stickers, post that Reel from the Instagram app.', es: 'Antwork publica tu vídeo con el audio que ya tiene. Para usar un sonido de la biblioteca de Instagram, o añadir stickers, publica ese Reel desde la app de Instagram.' },
      },
      {
        q: { en: 'Can I schedule Reels and carousels?', es: '¿Puedo programar Reels y carruseles?' },
        a: {
          en: 'Yes. A Reel is one video that also shows on your grid; a carousel holds up to {items} photos and videos, mixed. Add the files from the chat or the composer, approve the caption and pick the time.',
          es: 'Sí. Un Reel es un vídeo que también aparece en tu cuadrícula; un carrusel lleva hasta {items} fotos y vídeos, mezclados como quieras. Sube los archivos desde el chat o el editor, aprueba el texto y elige la hora.',
        },
      },
      {
        q: { en: 'Is it free to schedule Instagram posts?', es: '¿Es gratis programar publicaciones de Instagram?' },
        a: {
          en: 'Instagram\'s own scheduler and Meta Business Suite are free. Antwork is free for {free} connected accounts, for example Instagram plus one more, with no card to start.',
          es: 'El programador de Instagram y Meta Business Suite son gratis. Antwork es gratis para {free} cuentas conectadas, por ejemplo Instagram y otra más, y no pide tarjeta para empezar.',
        },
      },
    ],
  },

  x: {
    brand: '#000000',
    meta: {
      title: { en: 'How to Schedule a Tweet: Schedule Tweets from ChatGPT or Claude | Antwork', es: 'Programa tuits desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'How to schedule a tweet: X schedules posts from its own Composer. Antwork lets you schedule tweets from ChatGPT or Claude, drafted from your recent posts and checked against X\'s weighted {chars}-character limit. You approve each one. Free for {free} accounts.',
        es: 'Programa tuits desde ChatGPT o Claude. Los posts suenan como los últimos tuyos, se revisan contra el límite ponderado de {chars} caracteres de X y apruebas cada uno. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'X (Twitter) scheduler', es: 'Programador de X (Twitter)' },
    h1: { en: 'How to schedule a tweet, or a week of them, from ChatGPT or Claude.', es: 'Programa tuits desde ChatGPT o Claude, una semana de golpe.' },
    lede: {
      en: 'To schedule a tweet with Antwork, tell ChatGPT or Claude what you want to say this week. It drafts posts that sound like your last ones, you tweak what you want, and you schedule tweets that go out on X on time.',
      es: 'Cuéntale a ChatGPT o a Claude qué quieres contar esta semana. Redacta posts que suenan como los últimos tuyos, retocas lo que quieras y salen en X a su hora.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'We shipped the new pricing page, fixed the export bug and wrote a post on onboarding. Plan next week on X.', es: 'Sacamos la nueva página de precios, arreglamos el fallo de exportación y escribimos sobre onboarding. Planifica la semana que viene en X.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'Next week', es: 'La semana que viene' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'New pricing page is live. Free to start.', es: 'Nueva página de precios. Empezar es gratis.' },
        { en: 'Fixed: exports now keep your timezone.', es: 'Arreglado: las exportaciones mantienen tu zona horaria.' },
        { en: 'What we got wrong about onboarding', es: 'Lo que hicimos mal con el onboarding' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Posting on X every week is easy to plan and hard to keep up.', es: 'Publicar en X cada semana es fácil de planear y difícil de mantener.' },
      lines: [
        { en: 'You draft the tweet in ChatGPT, then copy it into X and set the time by hand.', es: 'Redactas el tuit en ChatGPT, lo copias en X y pones la hora a mano.' },
        { en: 'A link or an emoji changes the count, so a tweet that looks like it fits gets rejected.', es: 'Un enlace o un emoji cambia la cuenta, y un tuit que parece caber se rechaza.' },
        { en: 'Every post means opening the composer again, one tweet at a time.', es: 'Cada post es volver a abrir el editor, tuit a tuit.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week that posts itself.', es: 'Antwork convierte una conversación con tu IA en una semana que se publica sola.' },
    },
    how: {
      msg: { en: 'Turn our changelog into three posts for X next week.', es: 'Convierte nuestro changelog en tres posts para X la semana que viene.' },
      draft: { en: 'New: exports keep your timezone. Small fix, lots of you asked for it.', es: 'Novedad: las exportaciones mantienen tu zona horaria. Un cambio pequeño que muchos pedíais.' },
      steps: [
        { title: { en: 'Tell your AI what happened', es: 'Cuéntale a tu IA qué ha pasado' }, body: { en: 'A launch, a fix, an opinion. One sentence in ChatGPT or Claude is enough to start.', es: 'Un lanzamiento, un arreglo, una opinión. Una frase en ChatGPT o Claude basta para empezar.' } },
        { title: APPROVE_TITLE, body: { en: 'Posts start from your recent posts on X, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los posts parten de tus últimos posts en X, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Posts that read like your last ones, not like a chatbot.', es: 'Posts que se leen como los últimos tuyos, no como un chatbot.' },
      body: {
        en: 'Before it writes, your AI reads your most recent posts on X, skipping retweets and replies: how you open, how short you keep it, how you use links. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee tus posts más recientes en X, sin retuits ni respuestas: cómo empiezas, lo corto que lo dejas, cómo usas los enlaces. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every X account you connect', es: 'Funciona con cada cuenta de X que conectes' },
      pastLabel: { en: 'Your post, last month', es: 'Tu post, el mes pasado' },
      past: { en: 'Shipped dark mode. Took four tries. Thank you for the patience.', es: 'Sacamos el modo oscuro. Cuatro intentos. Gracias por la paciencia.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Shipped exports with timezones. Took two tries. Thank you for the bug reports.', es: 'Sacamos exportaciones con zona horaria. Dos intentos. Gracias por los avisos de fallos.' },
    },
    spotlight: {
      kind: 'counting',
      kicker: { en: 'Counts like X counts', es: 'Cuenta como cuenta X' },
      title: { en: 'Checked against X\'s real {chars}, before it is scheduled.', es: 'Revisado contra los {chars} reales de X antes de programarlo.' },
      body: {
        en: 'X weighs characters: every link counts as 23 and emoji count double. Antwork counts the same way, in the composer and in your AI, so a post that will not fit is caught at draft time, not at 9am.',
        es: 'X pondera los caracteres: cada enlace cuenta como 23 y los emojis cuentan doble. Antwork cuenta igual, en el editor y en tu IA, así que un post que no cabe se detecta al redactarlo, no a las 9 de la mañana.',
      },
      bullets: [
        { en: 'Up to 4 images, a GIF or a video per post', es: 'Hasta 4 imágenes, un GIF o un vídeo por post' },
        { en: 'One calendar with your other accounts', es: 'Un calendario con tus otras cuentas' },
      ],
    },
    howTo: {
      kicker: { en: 'How to schedule a tweet', es: 'Cómo programar un tuit' },
      title: { en: 'X can schedule a post on its own. Here is what a scheduler adds.', es: 'X ya programa posts por sí solo. Esto es lo que añade un programador.' },
      answer: {
        en: 'X\'s Help Center documents scheduling from its Composer at ads.x.com: write the post, open the arrow next to Post, pick a date and time and click Schedule. That works one post at a time, written by you. Antwork adds the rest: your AI drafts the week from your recent posts on X, each post is counted the way X counts before it is scheduled, and a post goes out when you ask, or on a schedule you set up.',
        es: 'El centro de ayuda de X explica cómo programar desde su Composer en ads.x.com: escribe el post, abre la flecha junto a Post, elige fecha y hora y pulsa Schedule. Funciona post a post, y lo escribes tú. Antwork añade lo demás: tu IA redacta la semana a partir de tus últimos posts en X, cada post se cuenta como lo cuenta X antes de programarlo y una publicación sale cuando tú lo pides, o según lo que dejes programado.',
      },
      native: {
        title: { en: 'In X', es: 'En X' },
        steps: [
          { en: 'Log in to ads.x.com and open the Composer tab on the left.', es: 'Entra en ads.x.com y abre la pestaña Composer, a la izquierda.' },
          { en: 'Write the post, click the arrow next to Post and choose the date and time.', es: 'Escribe el post, pulsa la flecha junto a Post y elige fecha y hora.' },
          { en: 'Click Schedule. The Posts tab, set to Scheduled, lists what is waiting to go out.', es: 'Pulsa Schedule. La pestaña Posts, en la vista Scheduled, muestra lo que está pendiente.' },
        ],
        source: { label: 'X Help', href: 'https://help.x.com/en/business-and-advertising/scheduled-tweets' },
      },
      antwork: {
        title: { en: 'From ChatGPT or Claude, with Antwork', es: 'Desde ChatGPT o Claude, con Antwork' },
        steps: [
          { en: 'Add Antwork to your AI app and connect X once, through X\'s own sign-in.', es: 'Añade Antwork a tu app de IA y conecta X una vez, con el inicio de sesión de X.' },
          { en: 'Ask for the posts and the times in plain words. Drafts start from your recent posts on X and are checked against X\'s weighted {chars} characters.', es: 'Pide los posts y las horas con tus palabras. Los borradores parten de tus últimos posts en X y se revisan contra los {chars} caracteres ponderados de X.' },
          { en: 'Approve each draft. It goes out at the time you picked, up to {days} days ahead on Free, any time on a paid plan, even with your laptop closed.', es: 'Aprueba cada borrador. Sale a la hora que elegiste, hasta con {days} días de antelación en Free, sin límite en un plan de pago, aunque cierres el portátil.' },
        ],
      },
    },
    compare: {
      line: { en: 'Using Buffer? Both connect to ChatGPT and Claude. With Antwork, posts start from your own recent posts, and you approve each one in the chat.', es: '¿Usas Buffer? Los dos se conectan a ChatGPT y Claude. Con Antwork, los posts parten de tus propios posts recientes y apruebas cada uno en el chat.' },
      href: '/compare/antwork-vs-buffer',
      label: { en: 'Antwork vs Buffer', es: 'Antwork vs Buffer' },
    },
    offer: { en: 'Start with X and one more account. Move to Pro when you post more.', es: 'Empieza con X y una cuenta más. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next week on X is one message away.', es: 'Tu próxima semana en X está a un mensaje.' },
      sub: { en: 'Connect X, tell your AI what is new, approve the week.', es: 'Conecta X, cuéntale a tu IA qué hay de nuevo y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can I schedule tweets on X for free?', es: '¿Puedo programar tuits en X gratis?' },
        a: { en: 'X\'s own Composer, at ads.x.com, has a schedule option. Antwork is free for {free} accounts and adds drafting from ChatGPT or Claude.', es: 'El Composer de X, en ads.x.com, tiene una opción para programar. Antwork es gratis para {free} cuentas y añade la redacción desde ChatGPT o Claude.' },
        source: { label: 'X Help', href: 'https://help.x.com/en/business-and-advertising/scheduled-tweets' },
      },
      {
        q: { en: 'What is the Twitter character limit?', es: '¿Cuál es el límite de caracteres de Twitter?' },
        a: { en: '{chars}, counted with weights: every link counts as 23 and emoji count as 2. Antwork counts the same way before a post is scheduled.', es: '{chars}, contados con pesos: cada enlace cuenta como 23 y cada emoji como 2. Antwork cuenta igual antes de programar un post.' },
        source: { label: 'X Developer docs', href: 'https://docs.x.com/fundamentals/counting-characters' },
      },
      {
        q: { en: 'How far ahead can I schedule a tweet?', es: '¿Con cuánta antelación puedo programar un tuit?' },
        a: { en: 'With Antwork, up to {days} days ahead on Free and any time on a paid plan.', es: 'Con Antwork, hasta {days} días en Free y sin límite en un plan de pago.' },
      },
      {
        q: { en: 'How many tweets can I schedule a day?', es: '¿Cuántos tuits puedo programar al día?' },
        a: {
          en: 'With Antwork, each X account can publish up to {capFree} posts in any 24 hours on the Free plan, and {capPaid} on Pro or Business. Scheduled posts count toward it, so your AI hears the limit before it drafts.',
          es: 'Con Antwork, cada cuenta de X puede publicar hasta {capFree} posts en 24 horas en el plan Free, y {capPaid} en Pro o Business. Los posts programados cuentan, así que tu IA conoce el límite antes de redactar.',
        },
      },
      {
        q: { en: 'Can I schedule a thread?', es: '¿Puedo programar un hilo?' },
        a: {
          en: 'Not yet. Antwork publishes each X post on its own, with up to 4 images, a GIF or a video, not as a chain of replies. For a thread, schedule the first post and add the replies on X.',
          es: 'Todavía no. Antwork publica cada post de X por separado, con hasta 4 imágenes, un GIF o un vídeo, no como una cadena de respuestas. Para un hilo, programa el primer post y añade las respuestas en X.',
        },
      },
      {
        q: { en: 'Can I add images or video?', es: '¿Puedo añadir imágenes o vídeo?' },
        a: { en: 'Up to 4 images, or 1 GIF, or 1 video of up to 140 seconds. Images and video cannot be mixed in one post.', es: 'Hasta 4 imágenes, o 1 GIF, o 1 vídeo de hasta 140 segundos. No se pueden mezclar imágenes y vídeo en un post.' },
      },
      {
        q: { en: 'Where do I see my scheduled tweets?', es: '¿Dónde veo mis tuits programados?' },
        a: { en: 'On Antwork\'s calendar, next to your other accounts, or ask your AI to list them.', es: 'En el calendario de Antwork, junto a tus otras cuentas, o pídele a tu IA que te los liste.' },
      },
    ],
  },

  facebook: {
    brand: '#1877F2',
    meta: {
      title: { en: 'Schedule Facebook Posts from ChatGPT or Claude | Antwork', es: 'Programa posts de Facebook desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'A Facebook Page scheduler you run from ChatGPT or Claude. Drafts sound like your Page, you approve each one, and they go out on schedule. Free for {free} accounts.',
        es: 'Un programador de páginas de Facebook que manejas desde ChatGPT o Claude. Los borradores suenan a tu página, apruebas cada uno y salen a su hora. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Facebook Page scheduler', es: 'Programador de páginas de Facebook' },
    h1: { en: 'Schedule Facebook posts from ChatGPT or Claude.', es: 'Programa posts de Facebook desde ChatGPT o Claude.' },
    lede: {
      en: 'Tell ChatGPT or Claude what is happening this week. It drafts posts that sound like your Page\'s last ones, you tweak what you want, and they go out on your Facebook Page on schedule.',
      es: 'Cuéntale a ChatGPT o a Claude qué pasa esta semana. Redacta posts que suenan como los últimos de tu página, retocas lo que quieras y salen en tu página de Facebook a su hora.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Our weekend opening hours changed, we have a new menu and a staff photo. Plan next week on our Facebook Page.', es: 'Cambiamos el horario del fin de semana, tenemos carta nueva y una foto del equipo. Planifica la semana que viene en nuestra página de Facebook.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'Next week', es: 'La semana que viene' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'New weekend hours start Saturday', es: 'Nuevo horario de fin de semana desde el sábado' },
        { en: 'The autumn menu is here', es: 'Ya está aquí la carta de otoño' },
        { en: 'Meet the team behind the counter', es: 'Conoce al equipo de la barra' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Your Page should look alive. Most weeks, there is no time to feed it.', es: 'Tu página debería parecer viva. Casi todas las semanas, no hay tiempo para alimentarla.' },
      lines: [
        { en: 'You draft in ChatGPT, then copy and paste every post into Meta Business Suite.', es: 'Redactas en ChatGPT y luego copias y pegas cada post en Meta Business Suite.' },
        { en: 'The draft reads like the assistant, not like your Page.', es: 'El borrador suena al asistente, no a tu página.' },
        { en: 'One Page in your AI, another in a scheduler tab, and posts get lost in between.', es: 'Una página en tu IA, otra en una pestaña del programador, y los posts se pierden por el camino.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week that posts itself.', es: 'Antwork convierte una conversación con tu IA en una semana que se publica sola.' },
    },
    how: {
      msg: { en: 'Turn this week\'s news into three posts for our Facebook Page.', es: 'Convierte las novedades de esta semana en tres posts para nuestra página de Facebook.' },
      draft: { en: 'Autumn menu is here. Three new dishes, one old favourite back by request.', es: 'Ya está la carta de otoño. Tres platos nuevos y un clásico que vuelve porque lo pedisteis.' },
      steps: [
        { title: { en: 'Tell your AI what is happening', es: 'Cuéntale a tu IA qué está pasando' }, body: { en: 'New hours, a new menu, a team photo. One sentence in ChatGPT or Claude is enough to start.', es: 'Horario nuevo, carta nueva, una foto del equipo. Una frase en ChatGPT o Claude basta para empezar.' } },
        { title: APPROVE_TITLE, body: { en: 'Drafts start from your Page\'s recent posts, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los borradores parten de los últimos posts de tu página, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Posts that read like your Page, not like a chatbot.', es: 'Posts que se leen como tu página, no como un chatbot.' },
      body: {
        en: 'Before it writes, your AI reads your Page\'s most recent posts: how you greet people, how long you go, how you sign off. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee los posts más recientes de tu página: cómo saludas, cuánto te extiendes, cómo cierras. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Facebook Page you manage', es: 'Funciona con cada página de Facebook que gestionas' },
      pastLabel: { en: 'Your post, last month', es: 'Tu post, el mes pasado' },
      past: { en: 'Saturday brunch is back. Same eggs, same coffee, new playlist.', es: 'Vuelve el brunch de los sábados. Mismos huevos, mismo café, playlist nueva.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'The autumn menu is here. Same kitchen, three new dishes, one old favourite back.', es: 'Ya está la carta de otoño. La misma cocina, tres platos nuevos y vuelve un clásico.' },
    },
    spotlight: {
      kind: 'accounts',
      accounts: 'facebook',
      kicker: { en: 'Every Page you manage', es: 'Cada página que gestionas' },
      title: { en: 'One idea, every Page, each in its own voice.', es: 'Una idea, todas tus páginas, cada una con su voz.' },
      body: {
        en: 'Send the same news to each Page you manage as its own post, written for that Page. Text, up to {items} photos or one video per post, scheduled up to {days} days ahead on Free, any time on a paid plan.',
        es: 'Envía la misma noticia a cada página que gestionas como un post propio, escrito para esa página. Texto, hasta {items} fotos o un vídeo por post, programado hasta con {days} días en Free, sin límite en un plan de pago.',
      },
      bullets: [
        { en: 'Each Page gets its own version of the post', es: 'Cada página recibe su propia versión del post' },
        { en: 'Instagram and LinkedIn on the same calendar', es: 'Instagram y LinkedIn en el mismo calendario' },
      ],
    },
    compare: {
      line: { en: 'Using Buffer or Meta Business Suite? With Antwork, drafts start from your Page\'s own recent posts, and you approve each one in the chat.', es: '¿Usas Buffer o Meta Business Suite? Con Antwork, los borradores parten de los posts recientes de tu propia página y apruebas cada uno en el chat.' },
      href: '/compare/antwork-vs-buffer',
      label: { en: 'Antwork vs Buffer', es: 'Antwork vs Buffer' },
    },
    offer: { en: 'Start with a Page and Instagram. Move to Pro when you post more.', es: 'Empieza con una página e Instagram. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your Page\'s next week is one message away.', es: 'La próxima semana de tu página está a un mensaje.' },
      sub: { en: 'Connect your Page, tell your AI what is happening, approve the week.', es: 'Conecta tu página, cuéntale a tu IA qué pasa y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule Facebook posts?', es: '¿Se pueden programar posts en Facebook?' },
        a: { en: 'Yes. Pages can schedule posts in Meta Business Suite. Antwork schedules Page posts up to {days} days ahead on Free, any time on a paid plan, from ChatGPT, Claude or the web app.', es: 'Sí. Las páginas pueden programar posts en Meta Business Suite. Antwork programa posts de página hasta con {days} días en Free, sin límite en un plan de pago, desde ChatGPT, Claude o la web.' },
        source: { label: 'Facebook Help', href: 'https://www.facebook.com/help/389849807718635' },
      },
      {
        q: { en: 'Can I schedule to my personal profile or a Group?', es: '¿Puedo programar en mi perfil personal o en un grupo?' },
        a: { en: 'Not with Antwork: it posts to Facebook Pages. Group admins can schedule posts inside the group itself.', es: 'No con Antwork: publica en páginas de Facebook. Los administradores de un grupo pueden programar posts dentro del propio grupo.' },
        source: { label: 'Facebook Help', href: 'https://www.facebook.com/help/124331564818285' },
      },
      {
        q: { en: 'Does it post Stories or Reels?', es: '¿Publica Stories o Reels?' },
        a: { en: 'Stories, yes: one photo or one video of up to 60 seconds, without text. Feed posts take text, up to {items} photos, or one video.', es: 'Stories sí: una foto o un vídeo de hasta 60 segundos, sin texto. Los posts del feed llevan texto, hasta {items} fotos o un vídeo.' },
      },
      {
        q: { en: 'Does the AI write my posts?', es: '¿La IA escribe mis posts?' },
        a: { en: 'It helps with ideas and a first draft based on your Page\'s recent posts. A post goes out when you ask, or on a schedule you set up.', es: 'Te ayuda con ideas y un primer borrador basado en los últimos posts de tu página. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' },
      },
      FREE_FAQ({ en: 'What does it cost?', es: '¿Cuánto cuesta?' }),
    ],
  },

  tiktok: {
    brand: '#000000',
    meta: {
      title: { en: 'TikTok Scheduler for ChatGPT and Claude | Antwork', es: 'Programador de TikTok para ChatGPT y Claude | Antwork' },
      description: {
        en: 'Schedule TikTok videos from ChatGPT or Claude, up to {days} days ahead on Free, any time on a paid plan. Your AI drafts each caption with you, and you choose who sees each video. Free for {free} accounts.',
        es: 'Programa vídeos de TikTok desde ChatGPT o Claude, hasta con {days} días en Free, sin límite en un plan de pago. Tu IA prepara cada texto contigo y tú eliges quién ve cada vídeo. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'TikTok scheduler', es: 'Programador de TikTok' },
    crossLink: {
      line: {
        en: 'Posting the same video to YouTube Shorts and Instagram Reels too? There is a page for that.',
        es: '¿Publicas el mismo vídeo también en YouTube Shorts e Instagram Reels? Hay una página para eso.',
      },
      href: '/for/creators',
      label: { en: 'Shorts, TikTok and Reels from one chat', es: 'Shorts, TikTok y Reels desde un solo chat' },
    },
    h1: { en: 'The TikTok scheduler for ChatGPT and Claude.', es: 'El programador de TikTok para ChatGPT y Claude.' },
    lede: {
      en: 'Tell ChatGPT or Claude what each video is about and how you write. It drafts the captions with you, you choose who can see each one, and your videos go out on schedule.',
      es: 'Cuéntale a ChatGPT o a Claude de qué va cada vídeo y cómo escribes. Prepara los textos contigo, tú eliges quién puede ver cada uno y tus vídeos salen a su hora.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Write captions for these three videos and schedule them Monday, Wednesday and Friday at 7pm.', es: 'Escribe los textos de estos tres vídeos y prográmalos el lunes, miércoles y viernes a las 19:00.' },
    },
    scene: {
      kind: 'grid',
      title: { en: 'yourbrand', es: 'tumarca' },
      meta: { en: 'Next 7 days · 3 videos scheduled', es: 'Próximos 7 días · 3 vídeos programados' },
      items: [
        { en: 'Fri 19:00', es: 'Vie 19:00' },
        { en: 'Wed 19:00', es: 'Mié 19:00' },
        { en: 'Mon 19:00', es: 'Lun 19:00' },
      ],
      toast: { en: 'You approved 3 videos', es: 'Has aprobado 3 vídeos' },
    },
    problem: {
      statement: { en: 'The video is ready. The caption, the settings and the posting time are not.', es: 'El vídeo está listo. El texto, los ajustes y la hora de publicación, no.' },
      lines: [
        { en: 'Your script and caption live in ChatGPT, but the upload happens somewhere else.', es: 'Tu guion y tu texto están en ChatGPT, pero la subida ocurre en otro sitio.' },
        { en: 'TikTok\'s own scheduler reaches 10 days ahead, so the rest of the month waits.', es: 'El programador de TikTok llega a 10 días, así que el resto del mes espera.' },
        { en: 'Captions written from scratch do not sound like your channel.', es: 'Los textos escritos desde cero no suenan a tu canal.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week of videos that go out on their own.', es: 'Antwork convierte una conversación con tu IA en una semana de vídeos que salen solos.' },
    },
    how: {
      msg: { en: 'Write captions for my three new videos. Short and dry, like this one: Day 2. The legs are uneven.', es: 'Escribe los textos de mis tres vídeos nuevos. Cortos y secos, como este: Día 2. Las patas están desniveladas.' },
      draft: { en: 'Day 3 of building a desk from scrap wood. Today: the part that went wrong.', es: 'Día 3 construyendo un escritorio con madera reciclada. Hoy: lo que salió mal.' },
      steps: [
        { title: { en: 'Tell your AI what each video is about', es: 'Cuéntale a tu IA de qué va cada vídeo' }, body: { en: 'Attach the videos and a line about each. ChatGPT or Claude takes it from there.', es: 'Adjunta los vídeos y una línea sobre cada uno. ChatGPT o Claude se encarga del resto.' } },
        { title: { en: 'Choose who sees it, approve the rest', es: 'Elige quién lo ve y aprueba el resto' }, body: { en: 'Captions start from what you tell your AI about the video and your style. You pick each video\'s audience from TikTok\'s own options; a post goes out when you ask, or on a schedule you set up.', es: 'Los textos parten de lo que le cuentas a tu IA sobre el vídeo y tu estilo. Tú eliges la audiencia de cada vídeo entre las opciones de TikTok; una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        { title: STEP3_DEFAULT.title, body: { en: 'Pick the times, up to {days} days ahead on Free, any time on a paid plan. Videos go out from our servers, even with your laptop closed.', es: 'Elige las horas, hasta con {days} días en Free, sin límite en un plan de pago. Los vídeos salen desde nuestros servidores, aunque cierres el portátil.' } },
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Captions in your words, not a chatbot\'s.', es: 'Textos con tus palabras, no con las de un chatbot.' },
      body: {
        en: 'Your AI reads the captions on your recent public videos first, so drafts keep how you write, how short you keep it, how you use hashtags and emoji. You bring the video, keep the edits and have the final word.',
        es: 'Tu IA lee antes los textos de tus vídeos públicos recientes, así que los borradores mantienen cómo escribes, lo cortos que los dejas, cómo usas hashtags y emojis. Tú pones el vídeo, haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every TikTok account you connect', es: 'Funciona con cada cuenta de TikTok que conectes' },
      pastLabel: { en: 'Your caption, last month', es: 'Tu texto, el mes pasado' },
      past: { en: 'Day 2. The legs are uneven. We do not talk about it.', es: 'Día 2. Las patas están desniveladas. No hablamos de ello.' },
      nextLabel: { en: 'New caption', es: 'Nuevo texto' },
      next: { en: 'Day 3. Fixed the legs. Broke the top. Progress?', es: 'Día 3. Arreglé las patas. Rompí el tablero. ¿Progreso?' },
    },
    spotlight: {
      kind: 'audience',
      kicker: { en: 'Your call, every time', es: 'Tú decides, siempre' },
      title: { en: 'You choose who sees each video. Your AI never does.', es: 'Tú eliges quién ve cada vídeo. Tu IA, nunca.' },
      body: {
        en: 'Pick each video\'s audience from the options TikTok gives your account, and switch on the paid-partnership or AI-generated labels when they apply. Comments stay off until you turn them on.',
        es: 'Elige la audiencia de cada vídeo entre las opciones que TikTok da a tu cuenta y activa las etiquetas de colaboración pagada o contenido generado por IA cuando corresponda. Los comentarios están desactivados hasta que los actives.',
      },
      bullets: [
        { en: 'One video up to 10 minutes, or 1 to 35 photos', es: 'Un vídeo de hasta 10 minutos, o de 1 a 35 fotos' },
        { en: 'One calendar with your other accounts', es: 'Un calendario con tus otras cuentas' },
      ],
    },
    compare: {
      line: { en: 'Using Metricool or Buffer? With Antwork, your AI drafts each caption with you in the chat, and you approve each video before it goes out.', es: '¿Usas Metricool o Buffer? Con Antwork, tu IA prepara cada texto contigo en el chat y apruebas cada vídeo antes de que salga.' },
      href: '/compare/antwork-vs-metricool',
      label: { en: 'Antwork vs Metricool', es: 'Antwork vs Metricool' },
    },
    offer: { en: 'Start with TikTok and one more account. Move to Pro when you post more.', es: 'Empieza con TikTok y una cuenta más. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next week of TikToks is one message away.', es: 'Tu próxima semana de TikToks está a un mensaje.' },
      sub: { en: 'Connect TikTok, tell your AI about each video, approve the week.', es: 'Conecta TikTok, cuéntale a tu IA cada vídeo y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule TikTok posts?', es: '¿Se pueden programar posts en TikTok?' },
        a: { en: 'Yes. TikTok lets Creator and Business accounts schedule from 15 minutes to 10 days ahead. Antwork schedules up to {days} days ahead on Free, any time on a paid plan.', es: 'Sí. TikTok permite a las cuentas de Creador y Empresa programar de 15 minutos a 10 días vista. Antwork programa hasta con {days} días en Free, sin límite en un plan de pago.' },
        source: { label: 'TikTok for Business', href: 'https://ads.tiktok.com/business/en-US/blog/introducing-video-scheduler-now-you-can-plan-tiktoks-in-advance' },
      },
      {
        q: { en: 'Who decides who sees the video?', es: '¿Quién decide quién ve el vídeo?' },
        a: { en: 'You do, for every video, from the options TikTok offers your account. Your AI cannot choose it for you.', es: 'Tú, en cada vídeo, entre las opciones que TikTok ofrece a tu cuenta. Tu IA no puede elegirlo por ti.' },
      },
      {
        q: { en: 'Can I post photos?', es: '¿Puedo publicar fotos?' },
        a: { en: 'Yes. A post takes 1 to 35 photos, or one video of up to 10 minutes, never both.', es: 'Sí. Un post lleva de 1 a 35 fotos, o un vídeo de hasta 10 minutos, nunca ambos.' },
      },
      {
        q: { en: 'Does the AI make my videos?', es: '¿La IA hace mis vídeos?' },
        a: { en: 'No. It helps with ideas and captions, from what you tell it about each video and how you write. You bring the video and approve the post.', es: 'No. Te ayuda con ideas y textos, a partir de lo que le cuentas de cada vídeo y de cómo escribes. Tú pones el vídeo y apruebas el post.' },
      },
      FREE_FAQ({ en: 'What does it cost?', es: '¿Cuánto cuesta?' }),
    ],
  },

  youtube: {
    brand: '#FF0000',
    meta: {
      title: { en: 'Schedule YouTube Videos & Shorts from ChatGPT or Claude | Antwork', es: 'Programa vídeos y Shorts de YouTube desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'A YouTube scheduler you run from ChatGPT or Claude. Titles and descriptions sound like your channel, settings are set before upload, and Shorts are handled for you. Free for {free} accounts.',
        es: 'Un programador de YouTube que manejas desde ChatGPT o Claude. Los títulos y descripciones suenan a tu canal, los ajustes quedan listos antes de subir y los Shorts se gestionan solos. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'YouTube scheduler', es: 'Programador de YouTube' },
    crossLink: {
      line: {
        en: 'Posting the same Short to TikTok and Instagram Reels too? There is a page for that.',
        es: '¿Publicas el mismo Short también en TikTok e Instagram Reels? Hay una página para eso.',
      },
      href: '/for/creators',
      label: { en: 'Shorts, TikTok and Reels from one chat', es: 'Shorts, TikTok y Reels desde un solo chat' },
    },
    h1: { en: 'Schedule YouTube videos and Shorts from ChatGPT or Claude.', es: 'Programa vídeos y Shorts de YouTube desde ChatGPT o Claude.' },
    lede: {
      en: 'Tell ChatGPT or Claude what each video is about. It drafts titles and descriptions that sound like your channel, sets visibility and category, and your videos and Shorts go up on time.',
      es: 'Cuéntale a ChatGPT o a Claude de qué va cada vídeo. Redacta títulos y descripciones que suenan a tu canal, fija la visibilidad y la categoría, y tus vídeos y Shorts se suben a su hora.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Title and describe these three uploads like my last ones, and schedule them for Monday, Wednesday and Friday at 5pm.', es: 'Pon título y descripción a estas tres subidas como las últimas y prográmalas para el lunes, miércoles y viernes a las 17:00.' },
    },
    scene: {
      kind: 'uploads',
      title: { en: 'Your channel · next 7 days', es: 'Tu canal · próximos 7 días' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'How I plan a week of videos', es: 'Cómo planifico una semana de vídeos' },
        { en: 'The 30-second edit trick', es: 'El truco de edición de 30 segundos' },
        { en: 'Studio tour, one year in', es: 'Tour por el estudio, un año después' },
      ],
      toast: { en: 'You approved 3 uploads', es: 'Has aprobado 3 subidas' },
    },
    problem: {
      statement: { en: 'The video is edited. The upload screen is still waiting.', es: 'El vídeo está editado. La pantalla de subida sigue esperando.' },
      lines: [
        { en: 'Your AI drafts the title and description, then you retype them into YouTube Studio.', es: 'Tu IA redacta el título y la descripción y luego los vuelves a escribir en YouTube Studio.' },
        { en: 'Visibility, category and made-for-kids are one more checklist on every upload.', es: 'Visibilidad, categoría y contenido para niños son una lista más en cada subida.' },
        { en: 'Titles written from scratch do not sound like the videos your channel already publishes.', es: 'Los títulos escritos desde cero no suenan como los vídeos que ya publica tu canal.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week of uploads that go up on their own.', es: 'Antwork convierte una conversación con tu IA en una semana de subidas que se publican solas.' },
    },
    how: {
      msg: { en: 'Title and describe my three new uploads, like my last ones.', es: 'Pon título y descripción a mis tres subidas nuevas, como las últimas.' },
      draft: { en: 'How I plan a week of videos (and the one rule I never break)', es: 'Cómo planifico una semana de vídeos (y la única regla que nunca rompo)' },
      steps: [
        { title: { en: 'Tell your AI what each video is about', es: 'Cuéntale a tu IA de qué va cada vídeo' }, body: { en: 'Attach the videos and a line about each. ChatGPT or Claude takes it from there.', es: 'Adjunta los vídeos y una línea sobre cada uno. ChatGPT o Claude se encarga del resto.' } },
        { title: APPROVE_TITLE, body: { en: 'Titles and descriptions start from your recent videos, so they sound like your channel. A video goes up when you ask, or at the time you set.', es: 'Los títulos y descripciones parten de tus últimos vídeos, así que suenan a tu canal. Un vídeo se sube cuando tú lo pides, o a la hora que dejes puesta.' } },
        { title: STEP3_DEFAULT.title, body: { en: 'Pick the times, or let your AI spread the week. Uploads run on our servers, even with your laptop closed.', es: 'Elige las horas o deja que tu IA reparta la semana. Las subidas se hacen desde nuestros servidores, aunque cierres el portátil.' } },
      ],
    },
    voice: {
      kicker: { en: 'Sounds like your channel', es: 'Suena a tu canal' },
      title: { en: 'Titles and descriptions that sound like your channel.', es: 'Títulos y descripciones que suenan a tu canal.' },
      body: {
        en: 'Before it writes, your AI reads the titles and descriptions of your recent videos: how you name an episode, how much you put in the description. Titles stay within YouTube\'s 100 characters. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee los títulos y descripciones de tus últimos vídeos: cómo nombras un episodio, cuánto pones en la descripción. Los títulos respetan los 100 caracteres de YouTube. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every YouTube channel you connect', es: 'Funciona con cada canal de YouTube que conectes' },
      pastLabel: { en: 'Your title, last month', es: 'Tu título, el mes pasado' },
      past: { en: 'How I light a small studio for under $200', es: 'Cómo ilumino un estudio pequeño por menos de 200 $' },
      nextLabel: { en: 'New title', es: 'Nuevo título' },
      next: { en: 'How I plan a week of videos (and the one rule I never break)', es: 'Cómo planifico una semana de vídeos (y la única regla que nunca rompo)' },
    },
    spotlight: {
      kind: 'settings',
      kicker: { en: 'Shorts and long-form', es: 'Shorts y vídeos largos' },
      title: { en: 'Shorts and long videos, settings included.', es: 'Shorts y vídeos largos, con los ajustes incluidos.' },
      body: {
        en: 'Videos of three minutes or less go up as Shorts, with #Shorts added for you. Longer videos go up as they are. Visibility, category and made-for-kids are set in the web app, or by your AI before you approve.',
        es: 'Los vídeos de tres minutos o menos se suben como Shorts, con #Shorts añadido automáticamente. Los más largos se suben tal cual. Visibilidad, categoría y contenido para niños se fijan en la web, o tu IA los propone antes de que apruebes.',
      },
      bullets: [
        { en: 'Videos up to 1 GB, in MP4, MOV, WebM and more', es: 'Vídeos de hasta 1 GB, en MP4, MOV, WebM y más' },
        { en: 'One calendar with your other accounts', es: 'Un calendario con tus otras cuentas' },
      ],
    },
    offer: { en: 'Start with your channel and one more account. Move to Pro when you post more.', es: 'Empieza con tu canal y una cuenta más. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next week of uploads is one message away.', es: 'Tu próxima semana de subidas está a un mensaje.' },
      sub: { en: 'Connect YouTube, tell your AI about each video, approve the week.', es: 'Conecta YouTube, cuéntale a tu IA cada vídeo y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'How do I schedule a YouTube video?', es: '¿Cómo programo un vídeo de YouTube?' },
        a: { en: 'In YouTube Studio, upload it and choose Schedule on the Visibility step. With Antwork you approve the draft and pick a time up to {days} days ahead on Free, any time on a paid plan, and it uploads then.', es: 'En YouTube Studio, súbelo y elige Programar en el paso de Visibilidad. Con Antwork apruebas el borrador y eliges una hora hasta con {days} días en Free, sin límite en un plan de pago, y se sube entonces.' },
        source: { label: 'YouTube Help', href: 'https://support.google.com/youtube/answer/1270709' },
      },
      {
        q: { en: 'Can you schedule YouTube Shorts?', es: '¿Se pueden programar Shorts de YouTube?' },
        a: { en: 'Yes. Antwork treats videos of three minutes or less as Shorts, adds #Shorts, and schedules them like any other upload.', es: 'Sí. Antwork trata los vídeos de tres minutos o menos como Shorts, añade #Shorts y los programa como cualquier otra subida.' },
      },
      {
        q: { en: 'Can ChatGPT or Claude upload to YouTube?', es: '¿ChatGPT o Claude pueden subir a YouTube?' },
        a: { en: 'Not by themselves. Connect Antwork and your AI drafts the title, description and settings. You approve before anything goes up.', es: 'Por sí solos, no. Conecta Antwork y tu IA redacta el título, la descripción y los ajustes. Tú apruebas antes de que se suba nada.' },
      },
      {
        q: { en: 'How big can the video be?', es: '¿De qué tamaño puede ser el vídeo?' },
        a: { en: 'Up to 1 GB per file in Antwork, in MP4, MOV, WebM and other common formats.', es: 'Hasta 1 GB por archivo en Antwork, en MP4, MOV, WebM y otros formatos habituales.' },
      },
      FREE_FAQ({ en: 'Is it free?', es: '¿Es gratis?' }),
    ],
  },

  pinterest: {
    brand: '#E60023',
    meta: {
      title: { en: 'Pinterest Scheduler You Run from ChatGPT or Claude | Antwork', es: 'Programador de Pinterest desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Schedule pins from ChatGPT or Claude. Titles and descriptions sound like your best pins, your AI asks which board each one goes on, and you approve. Free for {free} accounts.',
        es: 'Programa pines desde ChatGPT o Claude. Los títulos y descripciones suenan como tus mejores pines, tu IA pregunta en qué tablero va cada uno y tú apruebas. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Pinterest scheduler', es: 'Programador de Pinterest' },
    h1: { en: 'The Pinterest scheduler you run from ChatGPT or Claude.', es: 'El programador de Pinterest que manejas desde ChatGPT o Claude.' },
    lede: {
      en: 'Tell ChatGPT or Claude what you are pinning this week. It drafts titles and descriptions that sound like your best pins, asks which board each one belongs on, and they go out on schedule.',
      es: 'Cuéntale a ChatGPT o a Claude qué vas a pinear esta semana. Redacta títulos y descripciones que suenan como tus mejores pines, pregunta en qué tablero va cada uno y salen a su hora.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Pin these three recipes to Weeknight dinners on Monday, Wednesday and Friday at 7pm.', es: 'Pinea estas tres recetas en Cenas entre semana el lunes, miércoles y viernes a las 19:00.' },
    },
    scene: {
      kind: 'grid',
      title: { en: 'Weeknight dinners', es: 'Cenas entre semana' },
      meta: { en: 'Board · 3 pins scheduled', es: 'Tablero · 3 pines programados' },
      items: [
        { en: 'Fri 19:00', es: 'Vie 19:00' },
        { en: 'Wed 19:00', es: 'Mié 19:00' },
        { en: 'Mon 19:00', es: 'Lun 19:00' },
      ],
      toast: { en: 'You approved 3 pins', es: 'Has aprobado 3 pines' },
    },
    problem: {
      statement: { en: 'Pins keep working for months. Making them every week is the hard part.', es: 'Los pines funcionan durante meses. Hacerlos cada semana es lo difícil.' },
      lines: [
        { en: 'Your AI writes the pin copy, then you paste it field by field into another tool.', es: 'Tu IA escribe el texto del pin y luego lo pegas campo a campo en otra herramienta.' },
        { en: 'Every pin needs a board, and a generic draft does not know which one.', es: 'Cada pin necesita un tablero, y un borrador genérico no sabe cuál.' },
        { en: 'Descriptions written from scratch never sound like the pins that already work for you.', es: 'Las descripciones escritas desde cero nunca suenan como los pines que ya te funcionan.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week of pins that go out on their own.', es: 'Antwork convierte una conversación con tu IA en una semana de pines que salen solos.' },
    },
    how: {
      msg: { en: 'Write pins for my three new recipes. Keep them like my last ones.', es: 'Escribe pines para mis tres recetas nuevas. Como los últimos.' },
      draft: { en: 'One-pan lemon chicken. Twenty minutes, one tray, almost no washing up.', es: 'Pollo al limón en una sola bandeja. Veinte minutos y casi nada que fregar.' },
      steps: [
        { title: { en: 'Tell your AI what you are pinning', es: 'Cuéntale a tu IA qué vas a pinear' }, body: { en: 'Share the images or videos and a line about each. ChatGPT or Claude takes it from there.', es: 'Comparte las imágenes o vídeos y una línea sobre cada uno. ChatGPT o Claude se encarga del resto.' } },
        { title: APPROVE_TITLE, body: { en: 'Titles and descriptions start from your recent pins, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los títulos y descripciones parten de tus últimos pines, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Pin titles and descriptions that sound like your best pins.', es: 'Títulos y descripciones que suenan como tus mejores pines.' },
      body: {
        en: 'Before it writes, your AI reads the titles and descriptions of your recent pins: how you name a recipe, how much you explain, which words you reach for. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee los títulos y descripciones de tus últimos pines: cómo nombras una receta, cuánto explicas, qué palabras usas. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Pinterest account you connect', es: 'Funciona con cada cuenta de Pinterest que conectes' },
      pastLabel: { en: 'Your pin, last month', es: 'Tu pin, el mes pasado' },
      past: { en: 'Crispy chickpea bowls. Fifteen minutes, one pan, endless toppings.', es: 'Boles de garbanzos crujientes. Quince minutos, una sartén, toppings infinitos.' },
      nextLabel: { en: 'New pin', es: 'Nuevo pin' },
      next: { en: 'One-pan lemon chicken. Twenty minutes, one tray, almost no washing up.', es: 'Pollo al limón en una sola bandeja. Veinte minutos y casi nada que fregar.' },
    },
    spotlight: {
      kind: 'boards',
      kicker: { en: 'Pinned to the right board', es: 'En el tablero correcto' },
      title: { en: 'Your AI knows your boards and asks before it pins.', es: 'Tu IA conoce tus tableros y pregunta antes de pinear.' },
      body: {
        en: 'It sees the boards on your account and checks which one each pin belongs on. In the Antwork web composer you can pick a board or create a new one without leaving the post. Video pins use your image, or the first frame, as the cover.',
        es: 'Ve los tableros de tu cuenta y comprueba en cuál va cada pin. En el editor de la web puedes elegir un tablero o crear uno nuevo sin salir del post. Los pines de vídeo usan tu imagen, o el primer fotograma, como portada.',
      },
      bullets: [
        { en: 'Image and video pins', es: 'Pines de imagen y de vídeo' },
        { en: 'One calendar with your other accounts', es: 'Un calendario con tus otras cuentas' },
      ],
    },
    compare: {
      line: { en: 'Using Tailwind or Buffer? With Antwork, pins start from your own recent pins, your AI asks which board, and you approve each one in the chat.', es: '¿Usas Tailwind o Buffer? Con Antwork, los pines parten de tus propios pines recientes, tu IA pregunta el tablero y apruebas cada uno en el chat.' },
      href: '/compare/buffer-alternatives',
      label: { en: 'Buffer alternatives', es: 'Alternativas a Buffer' },
    },
    offer: { en: 'Start with Pinterest and one more account. Move to Pro when you post more.', es: 'Empieza con Pinterest y una cuenta más. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next week of pins is one message away.', es: 'Tu próxima semana de pines está a un mensaje.' },
      sub: { en: 'Connect Pinterest, tell your AI what you are pinning, approve the week.', es: 'Conecta Pinterest, cuéntale a tu IA qué vas a pinear y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule pins on Pinterest?', es: '¿Se pueden programar pines en Pinterest?' },
        a: { en: 'Yes. Business accounts can schedule up to 10 pins at a time, up to 30 days ahead. Antwork schedules up to {days} days ahead on Free, any time on a paid plan, and an account can hold 100 scheduled pins at a time on the Free plan, 1,000 on a paid one.', es: 'Sí. Las cuentas de empresa pueden programar hasta 10 pines a la vez, con hasta 30 días. Antwork programa hasta con {days} días en Free, sin límite en un plan de pago, y una cuenta puede tener 100 pines programados a la vez en el plan Free, 1.000 en uno de pago.' },
        source: { label: 'Pinterest Help', href: 'https://help.pinterest.com/en-gb/business/article/schedule-pins' },
      },
      FREE_FAQ(
        { en: 'Is there a free Pinterest scheduler?', es: '¿Hay algún programador de Pinterest gratis?' },
        { en: 'Pinterest\'s own scheduler is free.', es: 'El programador de Pinterest es gratis.' },
      ),
      {
        q: { en: 'Can ChatGPT or Claude post to Pinterest?', es: '¿ChatGPT o Claude pueden publicar en Pinterest?' },
        a: { en: 'Not by themselves. Connect Antwork and your AI drafts the pin and asks which board it goes on. You approve, then schedule or publish.', es: 'Por sí solos, no. Conecta Antwork y tu IA redacta el pin y pregunta en qué tablero va. Tú apruebas y lo programas o publicas.' },
      },
      {
        q: { en: 'What size should a pin be?', es: '¿Qué tamaño debe tener un pin?' },
        a: { en: 'Antwork publishes 2:3 images (JPG or PNG) and 9:16 videos of up to 15 minutes, and resizes images automatically.', es: 'Antwork publica imágenes 2:3 (JPG o PNG) y vídeos 9:16 de hasta 15 minutos, y ajusta el tamaño de las imágenes automáticamente.' },
      },
      {
        q: { en: 'Do I need a board first?', es: '¿Necesito un tablero primero?' },
        a: { en: 'Yes, every pin goes on a board. If you have none, create one in Antwork\'s web app or on pinterest.com.', es: 'Sí, cada pin va en un tablero. Si no tienes ninguno, crea uno en la web de Antwork o en pinterest.com.' },
      },
    ],
  },

  threads: {
    brand: '#000000',
    meta: {
      title: { en: 'Schedule Threads Posts from ChatGPT or Claude | Antwork', es: 'Programa posts de Threads desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Schedule Threads posts and carousels from ChatGPT or Claude. Posts sound like your recent ones and you approve each one. Free for {free} accounts.',
        es: 'Programa posts y carruseles de Threads desde ChatGPT o Claude. Los posts suenan como los últimos tuyos y apruebas cada uno. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Threads scheduler', es: 'Programador de Threads' },
    h1: { en: 'Schedule Threads posts from ChatGPT or Claude.', es: 'Programa posts de Threads desde ChatGPT o Claude.' },
    lede: {
      en: 'Tell ChatGPT or Claude what you want to share this week. It drafts posts that sound like your last ones, you tweak what you want, and they go out on Threads on schedule.',
      es: 'Cuéntale a ChatGPT o a Claude qué quieres compartir esta semana. Redacta posts que suenan como los últimos tuyos, retocas lo que quieras y salen en Threads a su hora.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Three Threads posts for next week: the launch, a behind-the-scenes photo set, and a question for our followers.', es: 'Tres posts de Threads para la semana que viene: el lanzamiento, unas fotos entre bastidores y una pregunta a nuestros seguidores.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'Next week', es: 'La semana que viene' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'It is live. Here is what changed and why.', es: 'Ya está. Esto es lo que cambia y por qué.' },
        { en: 'Behind the scenes: 6 photos from launch week', es: 'Entre bastidores: 6 fotos de la semana de lanzamiento' },
        { en: 'What should we build next? Tell us below', es: '¿Qué hacemos ahora? Contádnoslo abajo' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Threads moves fast. Your week moves faster.', es: 'Threads va rápido. Tu semana, más.' },
      lines: [
        { en: 'You write the post with your AI, then retype it into the Threads app.', es: 'Escribes el post con tu IA y luego lo vuelves a escribir en la app de Threads.' },
        { en: 'Photo and video sets have to be put together by hand every time.', es: 'Los conjuntos de fotos y vídeos hay que montarlos a mano cada vez.' },
        { en: 'The post you meant to write after the event, written a week later.', es: 'El post que ibas a escribir después del evento, escrito una semana tarde.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week that posts itself.', es: 'Antwork convierte una conversación con tu IA en una semana que se publica sola.' },
    },
    how: {
      msg: { en: 'Turn our launch notes into three Threads posts for next week.', es: 'Convierte las notas del lanzamiento en tres posts de Threads para la semana que viene.' },
      draft: { en: 'It is live. Here is what changed, what we cut, and why.', es: 'Ya está. Esto es lo que cambia, lo que quitamos y por qué.' },
      steps: [
        { title: { en: 'Tell your AI what happened', es: 'Cuéntale a tu IA qué ha pasado' }, body: { en: 'A launch, a photo set, a question. One sentence in ChatGPT or Claude is enough to start.', es: 'Un lanzamiento, unas fotos, una pregunta. Una frase en ChatGPT o Claude basta para empezar.' } },
        { title: APPROVE_TITLE, body: { en: 'Posts start from your recent Threads posts, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los posts parten de tus últimos posts de Threads, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Posts that read like your last ones, not like a chatbot.', es: 'Posts que se leen como los últimos tuyos, no como un chatbot.' },
      body: {
        en: 'Before it writes, your AI reads your recent Threads posts: how you open, how short you keep it, how you talk to followers. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee tus últimos posts de Threads: cómo empiezas, lo corto que lo dejas, cómo hablas a tus seguidores. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Threads account you connect', es: 'Funciona con cada cuenta de Threads que conectes' },
      pastLabel: { en: 'Your post, last month', es: 'Tu post, el mes pasado' },
      past: { en: 'Launch day. Small team, long week, very happy people.', es: 'Día de lanzamiento. Equipo pequeño, semana larga, gente muy contenta.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Shipped exports with timezones. Long week again, very happy people again.', es: 'Sacamos exportaciones con zona horaria. Otra semana larga, otra vez gente muy contenta.' },
    },
    spotlight: {
      kind: 'carousel',
      kicker: { en: 'Carousels, ready to go', es: 'Carruseles listos' },
      title: { en: 'Up to {items} photos and videos in one post.', es: 'Hasta {items} fotos y vídeos en un post.' },
      body: {
        en: 'Mix photos and videos in a single carousel and schedule it with the text, checked against Threads\' {chars}-character limit before it goes out.',
        es: 'Mezcla fotos y vídeos en un solo carrusel y prográmalo con el texto, revisado contra el límite de {chars} caracteres de Threads antes de salir.',
      },
      bullets: [
        { en: 'Videos up to 5 minutes', es: 'Vídeos de hasta 5 minutos' },
        { en: 'One calendar with your other accounts', es: 'Un calendario con tus otras cuentas' },
      ],
    },
    compare: {
      line: { en: "Comparing Threads MCP servers? Meta's own MCP servers manage ads and apps, not Threads posts. See which servers do post, checked on each vendor's page.", es: '¿Comparas servidores MCP de Threads? Los servidores MCP de Meta gestionan anuncios y apps, no posts de Threads. Mira cuáles sí publican, revisado en la página de cada proveedor.' },
      href: '/compare/meta-mcp-servers',
      label: { en: 'Meta and Threads MCP servers', es: 'Servidores MCP de Meta y Threads' },
    },
    offer: { en: 'Start with Threads and one more account. Move to Pro when you post more.', es: 'Empieza con Threads y una cuenta más. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next week on Threads is one message away.', es: 'Tu próxima semana en Threads está a un mensaje.' },
      sub: { en: 'Connect Threads, tell your AI what is new, approve the week.', es: 'Conecta Threads, cuéntale a tu IA qué hay de nuevo y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule Threads posts?', es: '¿Se pueden programar posts en Threads?' },
        a: { en: 'Yes. Threads can schedule posts in the app. With Antwork you schedule them from ChatGPT, Claude or the web app, next to your other accounts.', es: 'Sí. Threads permite programar posts en la app. Con Antwork los programas desde ChatGPT, Claude o la web, junto a tus otras cuentas.' },
        source: { label: 'Threads @creators', href: 'https://www.threads.com/@creators/post/DF53B4cJATQ' },
      },
      {
        q: { en: 'What is the Threads character limit?', es: '¿Cuál es el límite de caracteres de Threads?' },
        a: { en: 'Antwork checks each post against Threads\' {chars}-character limit before it is scheduled.', es: 'Antwork revisa cada post contra el límite de {chars} caracteres de Threads antes de programarlo.' },
      },
      {
        q: { en: 'How far ahead can I schedule?', es: '¿Con cuánta antelación puedo programar?' },
        a: { en: 'With Antwork, up to {days} days ahead on Free and any time on a paid plan.', es: 'Con Antwork, hasta {days} días en Free y sin límite en un plan de pago.' },
      },
      {
        q: { en: 'Can I add photos and videos?', es: '¿Puedo añadir fotos y vídeos?' },
        a: { en: 'Yes, up to {items} in one carousel, photos and videos mixed. Videos can run up to 5 minutes.', es: 'Sí, hasta {items} en un carrusel, mezclando fotos y vídeos. Los vídeos pueden durar hasta 5 minutos.' },
      },
      FREE_FAQ({ en: 'Is there a free Threads scheduler?', es: '¿Hay algún programador de Threads gratis?' }),
    ],
  },

  bluesky: {
    brand: '#1185FE',
    meta: {
      title: { en: 'Schedule Bluesky Posts from ChatGPT or Claude | Antwork', es: 'Programa posts de Bluesky desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Schedule Bluesky posts from ChatGPT or Claude. Connect with an app password, drafts start from your recent posts and fit the {chars}-character limit, and you approve each one. Free for {free} accounts.',
        es: 'Programa posts de Bluesky desde ChatGPT o Claude. Conecta con una contraseña de aplicación, los borradores parten de tus últimos posts y caben en {chars} caracteres, y apruebas cada uno. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Bluesky scheduler', es: 'Programador de Bluesky' },
    h1: { en: 'Schedule Bluesky posts from ChatGPT or Claude.', es: 'Programa posts de Bluesky desde ChatGPT o Claude.' },
    lede: {
      en: 'Tell your AI what you want to share. It drafts posts that sound like your recent ones and fit Bluesky\'s {chars} characters, you approve each one, and they go out on schedule.',
      es: 'Cuéntale a tu IA qué quieres compartir. Redacta posts que suenan como los últimos tuyos y caben en los {chars} caracteres de Bluesky, apruebas cada uno y salen a su hora.',
    },
    chat: {
      from: { en: 'You, in Claude', es: 'Tú, en Claude' },
      msg: { en: 'Three Bluesky posts for next week from our changelog. Keep them short, like my last ones.', es: 'Tres posts de Bluesky para la semana que viene con nuestro changelog. Cortos, como los últimos.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'Next week', es: 'La semana que viene' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'Exports keep your timezone now', es: 'Las exportaciones ya mantienen tu zona horaria' },
        { en: 'A first look at the new calendar', es: 'Un primer vistazo al nuevo calendario' },
        { en: 'What should we fix next?', es: '¿Qué arreglamos ahora?' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Bluesky rewards showing up. Most weeks, you do not get to it.', es: 'En Bluesky cuenta aparecer. Casi todas las semanas, no llegas.' },
      lines: [
        { en: 'The post you wrote in ChatGPT, retyped in the Bluesky app.', es: 'El post que escribiste en ChatGPT, vuelto a escribir en la app de Bluesky.' },
        { en: 'A cross-post from X, trimmed by hand until it fits.', es: 'Un post copiado de X, recortado a mano hasta que cabe.' },
        { en: 'A quiet week, then four posts in one evening.', es: 'Una semana en silencio y luego cuatro posts en una tarde.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week that posts itself.', es: 'Antwork convierte una conversación con tu IA en una semana que se publica sola.' },
    },
    how: {
      msg: { en: 'Turn our release notes into three Bluesky posts for next week.', es: 'Convierte las notas de la versión en tres posts de Bluesky para la semana que viene.' },
      draft: { en: 'Exports keep your timezone now. A small fix, and a big relief if you work across two.', es: 'Las exportaciones ya mantienen tu zona horaria. Un arreglo pequeño y un gran alivio si trabajas entre dos.' },
      steps: [
        { title: { en: 'Connect with an app password', es: 'Conecta con una contraseña de aplicación' }, body: { en: 'Make an app password in Bluesky and enter it in Antwork once, with your handle. Then ask Claude or ChatGPT for the week.', es: 'Crea una contraseña de aplicación en Bluesky e introdúcela una vez en Antwork, con tu usuario. Luego pide la semana a Claude o ChatGPT.' } },
        { title: APPROVE_TITLE, body: { en: 'Drafts start from your recent Bluesky posts, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los borradores parten de tus últimos posts de Bluesky, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Posts that read like your last ones, at Bluesky\'s length.', es: 'Posts que se leen como los últimos tuyos, a la medida de Bluesky.' },
      body: {
        en: 'Before it writes, your AI reads your recent Bluesky posts: how you open, how short you keep it, which ones got replies. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee tus últimos posts de Bluesky: cómo empiezas, lo corto que lo dejas, cuáles tuvieron respuestas. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Bluesky account you connect', es: 'Funciona con cada cuenta de Bluesky que conectes' },
      pastLabel: { en: 'Your post, last month', es: 'Tu post, el mes pasado' },
      past: { en: 'Shipped the calendar view. Three tries and one long walk.', es: 'Sacamos la vista de calendario. Tres intentos y un paseo largo.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Exports keep your timezone now. Fewer tries this time, same long walk.', es: 'Las exportaciones ya mantienen tu zona horaria. Menos intentos esta vez, el mismo paseo largo.' },
    },
    spotlight: {
      kind: 'facts',
      kicker: { en: 'Built for Bluesky', es: 'Hecho para Bluesky' },
      title: { en: 'Counted the way Bluesky counts, with the link card made for you.', es: 'Contado como cuenta Bluesky, con la tarjeta del enlace hecha.' },
      body: {
        en: 'An emoji or an accented letter is one character on Bluesky, and Antwork counts it the same way before a post is scheduled. A post with a link and no media gets its preview card from the page\'s own tags, and links, mentions and hashtags in the text are clickable.',
        es: 'Un emoji o una letra con tilde es un carácter en Bluesky, y Antwork lo cuenta igual antes de programar el post. Un post con un enlace y sin archivos lleva la tarjeta de vista previa sacada de la propia página, y los enlaces, menciones y hashtags del texto se pueden pulsar.',
      },
      bullets: [
        { en: 'Up to {images} images or one video', es: 'Hasta {images} imágenes o un vídeo' },
        { en: 'One calendar with your other accounts', es: 'Un calendario con tus otras cuentas' },
      ],
      card: { en: 'Your Bluesky post', es: 'Tu post de Bluesky' },
      rows: [
        { label: { en: 'Connects with', es: 'Se conecta con' }, value: { en: 'An app password', es: 'Una contraseña de aplicación' } },
        { label: { en: 'Text', es: 'Texto' }, value: { en: '{chars}, counted as you see them', es: '{chars}, contados como se ven' } },
        { label: { en: 'Images', es: 'Imágenes' }, value: { en: 'Up to {images}, {imageSize} each', es: 'Hasta {images}, {imageSize} cada una' } },
        { label: { en: 'Video', es: 'Vídeo' }, value: { en: '1, up to {videoSize}, {videoCeiling}', es: '1, hasta {videoSize}, {videoCeiling}' } },
        { label: { en: 'Metrics', es: 'Métricas' }, value: { en: 'Likes, reposts, replies, quotes', es: 'Me gusta, reposts, respuestas, citas' } },
      ],
    },
    offer: { en: 'Start with Bluesky free. Move to Pro when you post more.', es: 'Empieza con Bluesky gratis. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next week on Bluesky is one message away.', es: 'Tu próxima semana en Bluesky está a un mensaje.' },
      sub: { en: 'Connect Bluesky, tell your AI what is new, approve the week.', es: 'Conecta Bluesky, cuéntale a tu IA qué hay de nuevo y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule posts on Bluesky?', es: '¿Se pueden programar posts en Bluesky?' },
        a: { en: 'Yes, with Antwork: up to {days} days ahead on Free, any time on a paid plan, from ChatGPT, Claude or the web app, next to your other accounts.', es: 'Sí, con Antwork: hasta con {days} días en Free, sin límite en un plan de pago, desde ChatGPT, Claude o la web, junto a tus otras cuentas.' },
      },
      {
        q: { en: 'How do I connect Bluesky?', es: '¿Cómo conecto Bluesky?' },
        a: {
          en: 'With an app password, not your account password. In Bluesky, open Settings, Privacy and security, App passwords, and add one. Enter your handle and that app password in Antwork. Antwork keeps only the session Bluesky issues, never the password, and accounts on a self-hosted server work too.',
          es: 'Con una contraseña de aplicación, no la de tu cuenta. En Bluesky, abre Ajustes, Privacidad y seguridad, Contraseñas de aplicación, y añade una. Introduce tu usuario y esa contraseña en Antwork. Antwork solo guarda la sesión que emite Bluesky, nunca la contraseña, y también funcionan las cuentas en un servidor propio.',
        },
      },
      {
        q: { en: 'What is the Bluesky character limit?', es: '¿Cuál es el límite de caracteres de Bluesky?' },
        a: { en: '{chars} characters, counted as you see them: an emoji or an accented letter is one. Antwork checks each post the same way before it is scheduled.', es: '{chars} caracteres, contados como se ven: un emoji o una letra con tilde es uno. Antwork revisa cada post igual antes de programarlo.' },
      },
      {
        q: { en: 'Can I post images and video to Bluesky?', es: '¿Puedo publicar imágenes y vídeo en Bluesky?' },
        a: { en: 'Up to {images} images of {imageSize} each, or one video of up to {videoSize} ({videoCeiling}), but not both in one post.', es: 'Hasta {images} imágenes de {imageSize} cada una, o un vídeo de hasta {videoSize} ({videoCeiling}), pero no las dos cosas en el mismo post.' },
      },
      {
        q: { en: 'Does Antwork show how my Bluesky posts did?', es: '¿Antwork muestra cómo les fue a mis posts de Bluesky?' },
        a: { en: 'Yes: likes, reposts, replies and quotes, read every few hours. Bluesky reports no views or impressions, so there are none to show.', es: 'Sí: me gusta, reposts, respuestas y citas, leídos cada pocas horas. Bluesky no da visualizaciones ni impresiones, así que no hay que mostrar.' },
      },
      FREE_FAQ({ en: 'Is there a free Bluesky scheduler?', es: '¿Hay algún programador de Bluesky gratis?' }),
    ],
  },

  discord: {
    brand: '#5865F2',
    meta: {
      title: { en: 'Schedule Discord Announcements from ChatGPT or Claude | Antwork', es: 'Programa anuncios en Discord desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Post and schedule Discord channel announcements from ChatGPT or Claude, through the channel\'s webhook. Mentions never ping and you approve each post. Free for {free} accounts.',
        es: 'Publica y programa anuncios en un canal de Discord desde ChatGPT o Claude, mediante el webhook del canal. Las menciones nunca avisan y apruebas cada post. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Discord announcements', es: 'Anuncios en Discord' },
    h1: { en: 'Schedule Discord announcements from ChatGPT or Claude.', es: 'Programa anuncios en Discord desde ChatGPT o Claude.' },
    lede: {
      en: 'Connect a channel with its webhook, tell your AI what is shipping, and approve the post. Antwork sends it to the channel on schedule, with mentions switched off so nobody is pinged by accident.',
      es: 'Conecta un canal con su webhook, cuéntale a tu IA qué vas a lanzar y aprueba el post. Antwork lo envía al canal a su hora, con las menciones desactivadas para que nadie reciba un aviso por error.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Announce Friday\'s release in #announcements at 17:00, with the changelog link and two screenshots.', es: 'Anuncia la versión del viernes en #anuncios a las 17:00, con el enlace al changelog y dos capturas.' },
    },
    scene: {
      kind: 'week',
      title: { en: '#announcements', es: '#anuncios' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'v2.4 is out: what changed', es: 'Ya está la v2.4: qué cambia' },
        { en: 'Community call this Thursday', es: 'Llamada de la comunidad este jueves' },
        { en: 'Two screenshots from the new editor', es: 'Dos capturas del nuevo editor' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Your community lives in Discord. Your announcements live in your head.', es: 'Tu comunidad vive en Discord. Tus anuncios viven en tu cabeza.' },
      lines: [
        { en: 'The release went out on Tuesday. The Discord post went out on Thursday.', es: 'La versión salió el martes. El mensaje en Discord, el jueves.' },
        { en: 'The same update, retyped for the channel after you wrote it everywhere else.', es: 'La misma novedad, reescrita para el canal después de escribirla en todas partes.' },
        { en: 'One @everyone in a draft away from pinging the whole server.', es: 'A un @everyone en un borrador de avisar a todo el servidor.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into announcements that go out on time.', es: 'Antwork convierte una conversación con tu IA en anuncios que salen a su hora.' },
    },
    how: {
      msg: { en: 'Write a short Discord announcement for Friday\'s release.', es: 'Escribe un anuncio corto en Discord para la versión del viernes.' },
      draft: { en: 'v2.4 is out. Exports keep your timezone, and the calendar has a week view. Full notes in #changelog.', es: 'Ya está la v2.4. Las exportaciones mantienen tu zona horaria y el calendario tiene vista semanal. Notas completas en #changelog.' },
      steps: [
        { title: { en: 'Make a webhook, paste it once', es: 'Crea un webhook y pégalo una vez' }, body: { en: 'In Discord, make a webhook for the channel under Server Settings, Integrations. Paste its URL into Antwork, then ask Claude or ChatGPT for the post.', es: 'En Discord, crea un webhook para el canal en Ajustes del servidor, Integraciones. Pega su URL en Antwork y luego pide el post a Claude o ChatGPT.' } },
        { title: APPROVE_TITLE, body: { en: 'Antwork cannot read the channel, so share an announcement you liked and your AI follows it. A post goes out when you ask, or on a schedule you set up.', es: 'Antwork no puede leer el canal, así que comparte un anuncio que te gustara y tu IA lo sigue. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Your tone, from your example', es: 'Tu tono, a partir de tu ejemplo' },
      title: { en: 'Announcements that sound like your community, not a press release.', es: 'Anuncios que suenan a tu comunidad, no a una nota de prensa.' },
      body: {
        en: 'A webhook can post but not read, so there are no past messages to learn from. Paste an announcement you were happy with and your AI follows its length, its emoji and how it signs off. You keep the edits and the final word.',
        es: 'Un webhook puede publicar pero no leer, así que no hay mensajes anteriores de los que aprender. Pega un anuncio que te convenciera y tu IA sigue su longitud, sus emojis y cómo se despide. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Discord channel you connect', es: 'Funciona con cada canal de Discord que conectes' },
      pastLabel: { en: 'The example you shared', es: 'El ejemplo que compartiste' },
      past: { en: '🚀 v2.3 is live. Bulk scheduling is here. Full notes in #changelog.', es: '🚀 Ya está la v2.3. Llega la programación en bloque. Notas completas en #changelog.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: '🚀 v2.4 is live. Exports keep your timezone now. Full notes in #changelog.', es: '🚀 Ya está la v2.4. Las exportaciones ya mantienen tu zona horaria. Notas completas en #changelog.' },
    },
    spotlight: {
      kind: 'facts',
      kicker: { en: 'Safe to send', es: 'Seguro de enviar' },
      title: { en: 'Mentions never ping, and every file is checked before it goes.', es: 'Las menciones nunca avisan, y cada archivo se revisa antes de salir.' },
      body: {
        en: 'Antwork sends every message with mentions switched off, so @everyone, @here and role mentions in a draft show as text and notify nobody. Each attachment is checked against Discord\'s {imageSize} limit for a server without boosts before the post is scheduled, not after it fails.',
        es: 'Antwork envía cada mensaje con las menciones desactivadas, así que @everyone, @here y las menciones a roles de un borrador se ven como texto y no avisan a nadie. Cada adjunto se revisa contra el límite de {imageSize} de Discord para servidores sin mejoras antes de programar el post, no después de que falle.',
      },
      bullets: [
        { en: 'Up to {items} images and videos in one message', es: 'Hasta {items} imágenes y vídeos en un mensaje' },
        { en: 'Delete it in Antwork and it leaves the channel', es: 'Bórralo en Antwork y desaparece del canal' },
      ],
      card: { en: 'Your Discord post', es: 'Tu mensaje de Discord' },
      rows: [
        { label: { en: 'Connects with', es: 'Se conecta con' }, value: { en: 'The channel\'s webhook', es: 'El webhook del canal' } },
        { label: { en: 'Text', es: 'Texto' }, value: { en: '{chars} characters', es: '{chars} caracteres' } },
        { label: { en: 'Attachments', es: 'Adjuntos' }, value: { en: 'Up to {items}, images and video mixed', es: 'Hasta {items}, imágenes y vídeo mezclados' } },
        { label: { en: 'File size', es: 'Tamaño' }, value: { en: '{imageSize} each', es: '{imageSize} cada uno' } },
        { label: { en: 'Mentions', es: 'Menciones' }, value: { en: 'Never ping', es: 'Nunca avisan' } },
      ],
    },
    offer: { en: 'Start with Discord free. Move to Pro when you post more.', es: 'Empieza con Discord gratis. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next announcement is one message away.', es: 'Tu próximo anuncio está a un mensaje.' },
      sub: { en: 'Connect a channel, tell your AI what is shipping, approve the post.', es: 'Conecta un canal, cuéntale a tu IA qué vas a lanzar y aprueba el post.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule messages on Discord?', es: '¿Se pueden programar mensajes en Discord?' },
        a: { en: 'With Antwork, yes: connect a channel through its webhook and schedule posts up to {days} days ahead on Free, any time on a paid plan, from ChatGPT, Claude or the web app.', es: 'Con Antwork, sí: conecta un canal mediante su webhook y programa posts hasta con {days} días en Free, sin límite en un plan de pago, desde ChatGPT, Claude o la web.' },
      },
      {
        q: { en: 'How do I connect a Discord channel?', es: '¿Cómo conecto un canal de Discord?' },
        a: {
          en: 'Make a webhook for it: in Discord, open Server Settings, Integrations, Webhooks, New Webhook, pick the channel and copy the webhook URL. You need the Manage Webhooks permission. Paste the URL into Antwork. Each channel you connect is one account.',
          es: 'Crea un webhook para él: en Discord, abre Ajustes del servidor, Integraciones, Webhooks, Nuevo webhook, elige el canal y copia la URL del webhook. Necesitas el permiso Gestionar webhooks. Pega la URL en Antwork. Cada canal que conectas es una cuenta.',
        },
        source: { label: 'Discord Developer Docs', href: 'https://discord.com/developers/docs/resources/webhook' },
      },
      {
        q: { en: 'Will a post ping @everyone?', es: '¿Un post avisará a @everyone?' },
        a: { en: 'No. Antwork sends every message with mentions switched off, so @everyone, @here and role mentions show as text and notify nobody.', es: 'No. Antwork envía cada mensaje con las menciones desactivadas, así que @everyone, @here y las menciones a roles se ven como texto y no avisan a nadie.' },
      },
      {
        q: { en: 'How big can attachments be?', es: '¿Qué tamaño pueden tener los adjuntos?' },
        a: { en: 'Up to {items} images and videos per message, each at most {imageSize}, Discord\'s limit for a server without boosts. A webhook cannot tell whether the server is boosted, so Antwork holds every file to that limit.', es: 'Hasta {items} imágenes y vídeos por mensaje, de {imageSize} como mucho cada uno, el límite de Discord para un servidor sin mejoras. Un webhook no sabe si el servidor está mejorado, así que Antwork aplica ese límite a todos.' },
      },
      {
        q: { en: 'Does Antwork show reactions or views for Discord posts?', es: '¿Antwork muestra reacciones o visualizaciones de los posts de Discord?' },
        a: { en: 'No. A webhook can post and delete its own messages but cannot read the channel, so there are no metrics for Discord posts.', es: 'No. Un webhook puede publicar y borrar sus propios mensajes pero no leer el canal, así que no hay métricas de los posts de Discord.' },
      },
      {
        q: { en: 'Which name do the posts appear under?', es: '¿Con qué nombre aparecen los mensajes?' },
        a: { en: 'The name and avatar you gave the webhook in Discord. Change them there and later posts use the new ones.', es: 'El nombre y el avatar que le diste al webhook en Discord. Si los cambias allí, los siguientes mensajes usan los nuevos.' },
      },
      FREE_FAQ({ en: 'Is Antwork free for Discord?', es: '¿Antwork es gratis para Discord?' }),
    ],
  },

  mastodon: {
    brand: '#6364FF',
    meta: {
      title: { en: 'Schedule Mastodon Posts from ChatGPT or Claude | Antwork', es: 'Programa posts de Mastodon desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Schedule Mastodon posts from ChatGPT or Claude, on any server. Drafts start from your recent posts, you approve each one, and they go out on time. Free for {free} accounts.',
        es: 'Programa posts de Mastodon desde ChatGPT o Claude, en cualquier servidor. Los borradores parten de tus últimos posts, apruebas cada uno y salen a su hora. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Mastodon scheduler', es: 'Programador de Mastodon' },
    h1: { en: 'Schedule Mastodon posts from ChatGPT or Claude, on any server.', es: 'Programa posts de Mastodon desde ChatGPT o Claude, en cualquier servidor.' },
    lede: {
      en: 'Sign in on your own server, tell your AI what is new, and approve the week. Drafts start from your recent Mastodon posts and go out on schedule.',
      es: 'Inicia sesión en tu propio servidor, cuéntale a tu IA qué hay de nuevo y aprueba la semana. Los borradores parten de tus últimos posts de Mastodon y salen a su hora.',
    },
    chat: {
      from: { en: 'You, in Claude', es: 'Tú, en Claude' },
      msg: { en: 'Three Mastodon posts for this week about the open-source release, with the hashtags people there follow.', es: 'Tres posts de Mastodon para esta semana sobre la versión de código abierto, con los hashtags que allí se siguen.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'This week', es: 'Esta semana' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'The source is public now', es: 'El código ya es público' },
        { en: 'How the sync engine works', es: 'Cómo funciona el motor de sincronización' },
        { en: 'Thank you, first contributors', es: 'Gracias, primeros colaboradores' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Your most loyal readers are on Mastodon. It is also the network you post to last.', es: 'Tus lectores más fieles están en Mastodon. Y es la red en la que publicas la última.' },
      lines: [
        { en: 'You post on X, then copy it to Mastodon by hand, if you remember.', es: 'Publicas en X y luego lo copias a mano en Mastodon, si te acuerdas.' },
        { en: 'A link shortener saving characters that Mastodon was never going to count.', es: 'Un acortador de enlaces ahorrando caracteres que Mastodon nunca iba a contar.' },
        { en: 'A quiet week, then four posts in one evening.', es: 'Una semana en silencio y luego cuatro posts en una tarde.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a week that posts itself.', es: 'Antwork convierte una conversación con tu IA en una semana que se publica sola.' },
    },
    how: {
      msg: { en: 'Turn our release notes into three Mastodon posts.', es: 'Convierte las notas de la versión en tres posts de Mastodon.' },
      draft: { en: 'The source is public now. Here is what is in it, and what we left out on purpose. #OpenSource', es: 'El código ya es público. Esto es lo que incluye y lo que dejamos fuera a propósito. #CódigoAbierto' },
      steps: [
        { title: { en: 'Sign in on your server', es: 'Inicia sesión en tu servidor' }, body: { en: 'Type your server, mastodon.social or any other, and sign in on its own page. Then ask Claude or ChatGPT for the week.', es: 'Escribe tu servidor, mastodon.social o cualquier otro, e inicia sesión en su propia página. Luego pide la semana a Claude o ChatGPT.' } },
        { title: APPROVE_TITLE, body: { en: 'Drafts start from your recent Mastodon posts, so they sound like you. A post goes out when you ask, or on a schedule you set up.', es: 'Los borradores parten de tus últimos posts de Mastodon, así que suenan a ti. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Sounds like you', es: 'Suena a ti' },
      title: { en: 'Posts that read like your last ones, hashtags and all.', es: 'Posts que se leen como los últimos tuyos, hashtags incluidos.' },
      body: {
        en: 'Before it writes, your AI reads your recent Mastodon posts: how long you go, which hashtags you use, how you talk to the people who boost you. You keep the edits and the final word.',
        es: 'Antes de escribir, tu IA lee tus últimos posts de Mastodon: cuánto te alargas, qué hashtags usas, cómo hablas a quienes te impulsan. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Mastodon account you connect', es: 'Funciona con cada cuenta de Mastodon que conectes' },
      pastLabel: { en: 'Your post, last month', es: 'Tu post, el mes pasado' },
      past: { en: 'Small release today: the CLI prints its config path now. Thanks to everyone who asked. #RustLang', es: 'Versión pequeña hoy: la CLI ya muestra la ruta de su configuración. Gracias a quienes lo pedisteis. #RustLang' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Bigger release today: the source is public. Thanks to everyone who kept asking. #OpenSource', es: 'Versión más grande hoy: el código es público. Gracias a quienes no dejasteis de pedirlo. #CódigoAbierto' },
    },
    spotlight: {
      kind: 'facts',
      kicker: { en: 'Measured like your server', es: 'Medido como tu servidor' },
      title: { en: 'Your server\'s limit, and links that cost {urlLength}.', es: 'El límite de tu servidor, y enlaces que cuentan {urlLength}.' },
      body: {
        en: '{chars} characters is Mastodon\'s default and a server can set its own: Antwork reads yours when you connect. Every link counts as {urlLength} characters however long it is, and a mention of someone on another server counts only as @name, so a draft is measured the way your server will measure it.',
        es: '{chars} caracteres es el valor por defecto de Mastodon y cada servidor puede fijar el suyo: Antwork lee el tuyo al conectarte. Cada enlace cuenta como {urlLength} caracteres sea cual sea su longitud, y una mención a alguien de otro servidor cuenta solo como @nombre, así que el borrador se mide como lo medirá tu servidor.',
      },
      bullets: [
        { en: 'Up to {images} images or one video', es: 'Hasta {images} imágenes o un vídeo' },
        { en: 'Favourites, boosts and replies, read for you', es: 'Favoritos, impulsos y respuestas, leídos por ti' },
      ],
      card: { en: 'Your Mastodon post', es: 'Tu post de Mastodon' },
      rows: [
        { label: { en: 'Server', es: 'Servidor' }, value: { en: 'Any Mastodon server', es: 'Cualquier servidor de Mastodon' } },
        { label: { en: 'Sign-in', es: 'Acceso' }, value: { en: 'Your server\'s own page', es: 'La página de tu servidor' } },
        { label: { en: 'Text', es: 'Texto' }, value: { en: '{chars} by default, or your server\'s', es: '{chars} por defecto, o los de tu servidor' } },
        { label: { en: 'Links', es: 'Enlaces' }, value: { en: '{urlLength} characters each', es: '{urlLength} caracteres cada uno' } },
        { label: { en: 'Media', es: 'Archivos' }, value: { en: 'Up to {images} images, or 1 video up to {videoSize}', es: 'Hasta {images} imágenes, o 1 vídeo de hasta {videoSize}' } },
      ],
    },
    offer: { en: 'Start with Mastodon free. Move to Pro when you post more.', es: 'Empieza con Mastodon gratis. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next week on Mastodon is one message away.', es: 'Tu próxima semana en Mastodon está a un mensaje.' },
      sub: { en: 'Connect your server, tell your AI what is new, approve the week.', es: 'Conecta tu servidor, cuéntale a tu IA qué hay de nuevo y aprueba la semana.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule posts on Mastodon?', es: '¿Se pueden programar posts en Mastodon?' },
        a: { en: 'Yes, with Antwork: up to {days} days ahead on Free, any time on a paid plan, from ChatGPT, Claude or the web app, next to your other accounts.', es: 'Sí, con Antwork: hasta con {days} días en Free, sin límite en un plan de pago, desde ChatGPT, Claude o la web, junto a tus otras cuentas.' },
      },
      {
        q: { en: 'Does it work with my server?', es: '¿Funciona con mi servidor?' },
        a: { en: 'With any Mastodon server: you type its address and sign in on its own page. Antwork registers itself with each server the first time someone from it connects, so small and self-run servers work the same as mastodon.social.', es: 'Con cualquier servidor de Mastodon: escribes su dirección e inicias sesión en su propia página. Antwork se registra en cada servidor la primera vez que alguien de allí se conecta, así que los servidores pequeños o propios funcionan igual que mastodon.social.' },
      },
      {
        q: { en: 'What is the Mastodon character limit?', es: '¿Cuál es el límite de caracteres de Mastodon?' },
        a: { en: '{chars} by default, and a server can set its own. Every link counts as {urlLength} characters and a remote mention counts only its @name. Antwork reads your server\'s limit when you connect and publishes up to it.', es: '{chars} por defecto, y cada servidor puede fijar el suyo. Cada enlace cuenta como {urlLength} caracteres y una mención remota cuenta solo su @nombre. Antwork lee el límite de tu servidor al conectarte y publica hasta ese límite.' },
        source: { label: 'Mastodon docs', href: 'https://docs.joinmastodon.org/user/posting/' },
      },
      {
        q: { en: 'Can I post images and video?', es: '¿Puedo publicar imágenes y vídeo?' },
        a: { en: 'Up to {images} images or one video of up to {videoSize}, but not both in one post.', es: 'Hasta {images} imágenes o un vídeo de hasta {videoSize}, pero no las dos cosas en el mismo post.' },
      },
      {
        q: { en: 'Does Antwork show how my Mastodon posts did?', es: '¿Antwork muestra cómo les fue a mis posts de Mastodon?' },
        a: { en: 'Yes: favourites, boosts and replies, as your home server counts them. Mastodon counts no views for anyone, so there are none to show.', es: 'Sí: favoritos, impulsos y respuestas, tal como los cuenta tu servidor. Mastodon no cuenta visualizaciones para nadie, así que no hay que mostrar.' },
      },
      {
        q: { en: 'Who can see the posts?', es: '¿Quién puede ver los posts?' },
        a: { en: 'Antwork publishes them as public posts, so they show on your profile and to the people who follow you.', es: 'Antwork los publica como posts públicos, así que se ven en tu perfil y los ve la gente que te sigue.' },
      },
      FREE_FAQ({ en: 'Is there a free Mastodon scheduler?', es: '¿Hay algún programador de Mastodon gratis?' }),
    ],
  },

  telegram: {
    brand: '#26A5E4',
    meta: {
      title: { en: 'Schedule Telegram Channel Posts from ChatGPT or Claude | Antwork', es: 'Programa posts en tu canal de Telegram desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Schedule posts to your Telegram channel from ChatGPT or Claude. Add Antwork\'s bot as an admin, approve each post, and it goes out on time as text, a photo or an album. Free for {free} accounts.',
        es: 'Programa posts en tu canal de Telegram desde ChatGPT o Claude. Añade el bot de Antwork como administrador, aprueba cada post y sale a su hora como texto, foto o álbum. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Telegram channel scheduler', es: 'Programador de canales de Telegram' },
    h1: { en: 'Schedule posts to your Telegram channel from ChatGPT or Claude.', es: 'Programa posts en tu canal de Telegram desde ChatGPT o Claude.' },
    lede: {
      en: 'Add Antwork\'s bot to your channel, tell your AI what is new, and approve the post. It goes out on schedule as text, a photo or video, or an album.',
      es: 'Añade el bot de Antwork a tu canal, cuéntale a tu IA qué hay de nuevo y aprueba el post. Sale a su hora como texto, foto o vídeo, o un álbum.',
    },
    crossLink: {
      line: {
        en: 'This page is about posting to a Telegram channel; to run Antwork from a Telegram chat instead, through an assistant that answers there, see its own page.',
        es: 'Esta página trata de publicar en un canal de Telegram; para manejar Antwork desde un chat de Telegram, con un asistente que responde allí, mira su propia página.',
      },
      href: '/automate/telegram',
      label: { en: 'Post from a Telegram chat', es: 'Publica desde un chat de Telegram' },
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Post the weekly update to my Telegram channel on Monday at 9, with these three photos.', es: 'Publica la novedad semanal en mi canal de Telegram el lunes a las 9, con estas tres fotos.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'Your channel', es: 'Tu canal' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: 'This week: what is new', es: 'Esta semana: qué hay de nuevo' },
        { en: 'Three photos from the workshop', es: 'Tres fotos del taller' },
        { en: 'Reminder: live Q&A on Thursday', es: 'Recordatorio: preguntas en directo el jueves' },
      ],
      toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
    },
    problem: {
      statement: { en: 'Your channel only grows if it hears from you. Your week has other plans.', es: 'Tu canal solo crece si sabe de ti. Tu semana tiene otros planes.' },
      lines: [
        { en: 'The update you wrote in ChatGPT, pasted into Telegram on your phone.', es: 'La novedad que escribiste en ChatGPT, pegada en Telegram desde el móvil.' },
        { en: 'A post that went out at midnight because that is when you remembered.', es: 'Un post que salió a medianoche porque fue cuando te acordaste.' },
        { en: 'Weeks of silence, then three posts in one evening.', es: 'Semanas de silencio y luego tres posts en una tarde.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into a channel that hears from you every week.', es: 'Antwork convierte una conversación con tu IA en un canal que sabe de ti cada semana.' },
    },
    how: {
      msg: { en: 'Write this week\'s channel update from my notes.', es: 'Escribe la novedad de esta semana para el canal con mis notas.' },
      draft: { en: 'This week: the new booking page is live, and Thursday\'s Q&A is open to everyone.', es: 'Esta semana: ya está la nueva página de reservas y las preguntas del jueves están abiertas a todos.' },
      steps: [
        { title: { en: 'Add the bot, name the channel', es: 'Añade el bot e indica el canal' }, body: { en: 'Make Antwork\'s bot an administrator with Post messages, then enter the channel\'s @username, or its id if it is private. Then ask Claude or ChatGPT for the post.', es: 'Haz administrador al bot de Antwork con Publicar mensajes e indica el @usuario del canal, o su id si es privado. Luego pide el post a Claude o ChatGPT.' } },
        { title: APPROVE_TITLE, body: { en: 'Antwork does not read your channel, so share a post you liked and your AI follows it. A post goes out when you ask, or on a schedule you set up.', es: 'Antwork no lee tu canal, así que comparte un post que te gustara y tu IA lo sigue. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Your tone, from your example', es: 'Tu tono, a partir de tu ejemplo' },
      title: { en: 'Channel posts in your voice, from one example.', es: 'Posts del canal con tu voz, a partir de un ejemplo.' },
      body: {
        en: 'Antwork does not read your channel\'s history, so there are no past posts to learn from. Paste a post you were happy with and your AI follows its length, its emoji and how you sign off. You keep the edits and the final word.',
        es: 'Antwork no lee el historial de tu canal, así que no hay posts anteriores de los que aprender. Pega uno que te convenciera y tu IA sigue su longitud, sus emojis y cómo te despides. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every channel you connect', es: 'Funciona con cada canal que conectes' },
      pastLabel: { en: 'The example you shared', es: 'El ejemplo que compartiste' },
      past: { en: 'Morning all ☀️ Two things this week: the workshop recap, and a new date for the Q&A.', es: 'Buenos días ☀️ Dos cosas esta semana: el resumen del taller y nueva fecha para las preguntas.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Morning all ☀️ Two things this week: the booking page is live, and Thursday\'s Q&A is open.', es: 'Buenos días ☀️ Dos cosas esta semana: ya está la página de reservas y las preguntas del jueves están abiertas.' },
    },
    spotlight: {
      kind: 'facts',
      kicker: { en: 'Two limits, handled', es: 'Dos límites, resueltos' },
      title: { en: '{chars} characters for text, {caption} for a caption.', es: '{chars} caracteres para el texto, {caption} para el pie.' },
      body: {
        en: 'A text post can run to {chars} characters. Once a photo, video or album is attached the text becomes its caption, and the limit is {caption}. Antwork holds a post with media to the caption limit from the draft on, and never splits it into a caption and a second message.',
        es: 'Un post de texto puede llegar a {chars} caracteres. En cuanto adjuntas una foto, un vídeo o un álbum, el texto pasa a ser su pie y el límite es {caption}. Antwork ajusta un post con archivos al límite del pie desde el borrador, y nunca lo parte en un pie y un segundo mensaje.',
      },
      bullets: [
        { en: 'Albums of up to {items} photos and videos', es: 'Álbumes de hasta {items} fotos y vídeos' },
        { en: 'Text goes out exactly as you wrote it', es: 'El texto sale tal cual lo escribiste' },
      ],
      card: { en: 'Your channel post', es: 'Tu post en el canal' },
      rows: [
        { label: { en: 'Connects with', es: 'Se conecta con' }, value: { en: 'Antwork\'s bot, as admin', es: 'El bot de Antwork, como administrador' } },
        { label: { en: 'Channel', es: 'Canal' }, value: { en: 'Public @username or private id', es: '@usuario público o id privado' } },
        { label: { en: 'Text', es: 'Texto' }, value: { en: '{chars} characters', es: '{chars} caracteres' } },
        { label: { en: 'Caption', es: 'Pie' }, value: { en: '{caption} with media', es: '{caption} con archivos' } },
        { label: { en: 'Album', es: 'Álbum' }, value: { en: 'Up to {items} photos and videos', es: 'Hasta {items} fotos y vídeos' } },
      ],
    },
    offer: { en: 'Start with your channel free. Move to Pro when you post more.', es: 'Empieza con tu canal gratis. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next channel post is one message away.', es: 'Tu próximo post en el canal está a un mensaje.' },
      sub: { en: 'Add the bot, tell your AI what is new, approve the post.', es: 'Añade el bot, cuéntale a tu IA qué hay de nuevo y aprueba el post.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule posts in a Telegram channel?', es: '¿Se pueden programar posts en un canal de Telegram?' },
        a: { en: 'With Antwork, yes: up to {days} days ahead on Free, any time on a paid plan, from ChatGPT, Claude or the web app, next to your other accounts.', es: 'Con Antwork, sí: hasta con {days} días en Free, sin límite en un plan de pago, desde ChatGPT, Claude o la web, junto a tus otras cuentas.' },
      },
      {
        q: { en: 'How do I connect my channel or group?', es: '¿Cómo conecto mi canal o grupo?' },
        a: {
          en: 'Add Antwork\'s bot to the channel as an administrator with the Post messages right, and Delete messages too if you want a post deleted in Antwork to leave the channel. For a group, add the bot as a member. Then enter the channel\'s or group\'s @username, or its numeric id for a private one. Antwork stores no Telegram password or token of yours. Personal chats cannot be connected.',
          es: 'Añade el bot de Antwork al canal como administrador con el permiso Publicar mensajes, y también Eliminar mensajes si quieres que un post borrado en Antwork desaparezca del canal. En un grupo, añade el bot como miembro. Luego indica el @usuario del canal o grupo, o su id numérico si es privado. Antwork no guarda ninguna contraseña ni token tuyo de Telegram. Los chats personales no se pueden conectar.',
        },
      },
      {
        q: { en: 'What is the Telegram character limit?', es: '¿Cuál es el límite de caracteres de Telegram?' },
        a: { en: '{chars} characters for a text post and {caption} for the caption on a photo, video or album. Antwork holds a post with media to the caption limit and never splits it into two messages.', es: '{chars} caracteres para un post de texto y {caption} para el pie de una foto, un vídeo o un álbum. Antwork ajusta un post con archivos al límite del pie y nunca lo parte en dos mensajes.' },
        source: { label: 'Telegram Bot API', href: 'https://core.telegram.org/bots/api' },
      },
      {
        q: { en: 'Can I post an album?', es: '¿Puedo publicar un álbum?' },
        a: { en: 'Yes: two to {items} photos and MP4 videos go out together as one album, with the text on the first. Photos up to {imageSize}, videos up to {videoSize}.', es: 'Sí: de dos a {items} fotos y vídeos MP4 salen juntos como un álbum, con el texto en el primero. Fotos de hasta {imageSize}, vídeos de hasta {videoSize}.' },
      },
      {
        q: { en: 'Does Antwork show views for Telegram posts?', es: '¿Antwork muestra las visualizaciones de los posts de Telegram?' },
        a: { en: 'No. Antwork reads your channel\'s subscriber count, but no views or reactions per post.', es: 'No. Antwork lee el número de suscriptores de tu canal, pero no las visualizaciones ni las reacciones de cada post.' },
      },
      {
        q: { en: 'Is this the same as using Antwork from Telegram?', es: '¿Es lo mismo que usar Antwork desde Telegram?' },
        a: { en: 'No. This page is about publishing to your channel through Antwork\'s bot. Running Antwork from a Telegram chat, through an assistant such as OpenClaw or Hermes Agent, has its own page, linked at the top of this one.', es: 'No. Esta página trata de publicar en tu canal con el bot de Antwork. Manejar Antwork desde un chat de Telegram, con un asistente como OpenClaw o Hermes Agent, tiene su propia página, enlazada arriba.' },
      },
      FREE_FAQ({ en: 'Is there a free Telegram channel scheduler?', es: '¿Hay algún programador gratis para canales de Telegram?' }),
    ],
  },

  // Read against src/lib/platforms/google-business (publisher, deleter, the
  // location picker in its callback) and the `google_business` rules,
  // 2026-10-31. No post fetcher and no metrics, so like Discord and Telegram
  // the page never says the AI reads your past updates: the example is yours.
  google_business: {
    brand: '#4285F4',
    meta: {
      title: { en: 'Schedule Google Business Profile Posts from ChatGPT or Claude | Antwork', es: 'Programa publicaciones en Google Business Profile desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Schedule Google Business Profile updates from ChatGPT or Claude. Pick your locations, approve each post, and it goes out on time with up to {images} photo. Free for {free} accounts.',
        es: 'Programa novedades en Google Business Profile desde ChatGPT o Claude. Elige tus ubicaciones, aprueba cada post y sale a su hora con hasta {images} foto. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Google Business Profile scheduler', es: 'Programador de Google Business Profile' },
    crossLink: {
      line: {
        en: 'Running a restaurant, salon, clinic or shop on Google, Instagram and Facebook together? There is a page for that week.',
        es: '¿Llevas un restaurante, peluquería, clínica o tienda en Google, Instagram y Facebook a la vez? Hay una página para esa semana.',
      },
      href: '/for/local-businesses',
      label: { en: 'Social media for local businesses', es: 'Redes sociales para negocios locales' },
    },
    h1: { en: 'Schedule Google Business Profile posts from ChatGPT or Claude.', es: 'Programa publicaciones en Google Business Profile desde ChatGPT o Claude.' },
    lede: {
      en: 'Connect the Google account that manages your business, pick the locations, and tell your AI what is new. You approve each update, and it goes out on schedule with up to {images} photo.',
      es: 'Conecta la cuenta de Google que gestiona tu negocio, elige las ubicaciones y cuéntale a tu IA qué hay de nuevo. Apruebas cada novedad y sale a su hora con hasta {images} foto.',
    },
    chat: {
      from: { en: 'You, in ChatGPT', es: 'Tú, en ChatGPT' },
      msg: { en: 'Post our new weekend hours to both shop locations on Friday morning, with this photo of the front door.', es: 'Publica el nuevo horario de fin de semana en las dos tiendas el viernes por la mañana, con esta foto de la entrada.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'Your locations', es: 'Tus ubicaciones' },
      meta: { en: '3 scheduled', es: '3 programadas' },
      items: [
        { en: 'New weekend hours', es: 'Nuevo horario de fin de semana' },
        { en: 'This month\'s seasonal menu', es: 'El menú de temporada de este mes' },
        { en: 'Closed on Monday for the holiday', es: 'Cerrado el lunes por festivo' },
      ],
      toast: { en: 'You approved 3 updates', es: 'Has aprobado 3 novedades' },
    },
    problem: {
      statement: { en: 'Your profile is what people see when they search for you. It still shows last spring\'s update.', es: 'Tu perfil es lo que la gente ve cuando te busca. Sigue mostrando la novedad de la primavera pasada.' },
      lines: [
        { en: 'The same update typed into each location, one at a time.', es: 'La misma novedad escrita en cada ubicación, una por una.' },
        { en: 'New hours on your website and social accounts, but not on Google.', es: 'El horario nuevo en tu web y tus redes, pero no en Google.' },
        { en: 'An update you meant to post before the weekend, remembered on Monday.', es: 'Una novedad que querías publicar antes del fin de semana y que recordaste el lunes.' },
      ],
      turn: { en: 'Antwork turns one conversation with your AI into updates on every location you choose.', es: 'Antwork convierte una conversación con tu IA en novedades en cada ubicación que elijas.' },
    },
    how: {
      msg: { en: 'Write this week\'s update for the shop from my notes.', es: 'Escribe la novedad de esta semana para la tienda con mis notas.' },
      draft: { en: 'New this week: we now open at 9 on Saturdays, and the winter menu is in. See you soon.', es: 'Novedad de esta semana: ahora abrimos a las 9 los sábados y ya está la carta de invierno. Hasta pronto.' },
      steps: [
        { title: { en: 'Connect, pick the locations', es: 'Conecta y elige las ubicaciones' }, body: { en: 'Sign in with the Google account that owns or manages the profile, then tick the locations this workspace posts to. Each one is its own account. Then ask Claude or ChatGPT for the update.', es: 'Inicia sesión con la cuenta de Google que es propietaria o gestiona el perfil y marca las ubicaciones en las que publica este espacio. Cada una es su propia cuenta. Luego pide la novedad a Claude o ChatGPT.' } },
        { title: APPROVE_TITLE, body: { en: 'Antwork does not read your past updates, so share one you liked and your AI follows it. A post goes out when you ask, or on a schedule you set up.', es: 'Antwork no lee tus novedades anteriores, así que comparte una que te gustara y tu IA la sigue. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Your tone, from your example', es: 'Tu tono, a partir de tu ejemplo' },
      title: { en: 'Updates in your voice, from one example.', es: 'Novedades con tu voz, a partir de un ejemplo.' },
      body: {
        en: 'Antwork does not read your profile\'s past updates, so there is nothing to learn from on Google\'s side. Paste an update you were happy with and your AI follows its length and the way you talk to customers. You keep the edits and the final word.',
        es: 'Antwork no lee las novedades anteriores de tu perfil, así que no hay nada de lo que aprender en Google. Pega una que te convenciera y tu IA sigue su longitud y tu forma de hablar a los clientes. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every location you connect', es: 'Funciona con cada ubicación que conectes' },
      pastLabel: { en: 'The example you shared', es: 'El ejemplo que compartiste' },
      past: { en: 'Good news: the terrace is open again from today. Come by for a coffee in the sun.', es: 'Buenas noticias: desde hoy vuelve a abrir la terraza. Pásate a tomar un café al sol.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Good news: we now open at 9 on Saturdays. Come by for breakfast before the market.', es: 'Buenas noticias: ahora abrimos a las 9 los sábados. Pásate a desayunar antes del mercado.' },
    },
    spotlight: {
      kind: 'facts',
      kicker: { en: 'What a post can carry', es: 'Qué lleva un post' },
      title: { en: '{chars} characters and up to {images} photo, per location.', es: '{chars} caracteres y hasta {images} foto, por ubicación.' },
      body: {
        en: 'Antwork publishes standard updates: text up to {chars} characters and up to {images} JPEG or PNG photo of up to {imageSize}. A photo Google would refuse for its format or size is converted to a JPEG first where it can be. Video, events, offers and buttons are not supported yet.',
        es: 'Antwork publica novedades estándar: texto de hasta {chars} caracteres y hasta {images} foto JPEG o PNG de hasta {imageSize}. Si Google rechazaría una foto por su formato o tamaño, primero se convierte a JPEG cuando es posible. Todavía no admite vídeo, eventos, ofertas ni botones.',
      },
      bullets: [
        { en: 'One account per location, each picked by you', es: 'Una cuenta por ubicación, cada una elegida por ti' },
        { en: 'Delete it in Antwork and it leaves your profile too', es: 'Bórrala en Antwork y desaparece también de tu perfil' },
      ],
      card: { en: 'Your Google update', es: 'Tu novedad en Google' },
      rows: [
        { label: { en: 'Connects with', es: 'Se conecta con' }, value: { en: 'The Google account that manages it', es: 'La cuenta de Google que lo gestiona' } },
        { label: { en: 'Account', es: 'Cuenta' }, value: { en: 'One per location', es: 'Una por ubicación' } },
        { label: { en: 'Text', es: 'Texto' }, value: { en: '{chars} characters', es: '{chars} caracteres' } },
        { label: { en: 'Photo', es: 'Foto' }, value: { en: 'Up to {images}, JPEG or PNG, {imageSize}', es: 'Hasta {images}, JPEG o PNG, {imageSize}' } },
        { label: { en: 'Not yet', es: 'Todavía no' }, value: { en: 'Video, events, offers, buttons', es: 'Vídeo, eventos, ofertas, botones' } },
      ],
    },
    offer: { en: 'Start with your first locations free. Move to Pro when you add more.', es: 'Empieza gratis con tus primeras ubicaciones. Pásate a Pro cuando añadas más.' },
    final: {
      headline: { en: 'Your next Google update is one message away.', es: 'Tu próxima novedad en Google está a un mensaje.' },
      sub: { en: 'Connect your profile, tell your AI what is new, approve the update.', es: 'Conecta tu perfil, cuéntale a tu IA qué hay de nuevo y aprueba la novedad.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule posts on Google Business Profile?', es: '¿Se pueden programar publicaciones en Google Business Profile?' },
        a: { en: 'With Antwork, yes: updates up to {days} days ahead on Free, any time on a paid plan, from ChatGPT, Claude or the web app, next to your other accounts.', es: 'Con Antwork, sí: novedades con hasta {days} días de antelación en Free, sin límite en un plan de pago, desde ChatGPT, Claude o la web, junto a tus otras cuentas.' },
      },
      {
        q: { en: 'How do I connect my business?', es: '¿Cómo conecto mi negocio?' },
        a: {
          en: 'Sign in with the Google account that owns or manages the Business Profile and allow Antwork to manage it on Google\'s screen. Antwork then lists every location that account can reach, and you tick the ones this workspace posts to. Each location is its own account.',
          es: 'Inicia sesión con la cuenta de Google que es propietaria o gestiona el Perfil de Empresa y permite que Antwork lo gestione en la pantalla de Google. Antwork muestra entonces todas las ubicaciones a las que llega esa cuenta y tú marcas las que publica este espacio. Cada ubicación es su propia cuenta.',
        },
      },
      {
        q: { en: 'What can a Google Business Profile post include?', es: '¿Qué puede incluir una publicación en Google Business Profile?' },
        a: {
          en: 'Through Antwork, a standard update: text up to {chars} characters and up to {images} JPEG or PNG photo of up to {imageSize}. Video, events, offers and call-to-action buttons are not supported yet.',
          es: 'Con Antwork, una novedad estándar: texto de hasta {chars} caracteres y hasta {images} foto JPEG o PNG de hasta {imageSize}. Todavía no admite vídeo, eventos, ofertas ni botones de llamada a la acción.',
        },
      },
      {
        q: { en: 'Can I post to several locations at once?', es: '¿Puedo publicar en varias ubicaciones a la vez?' },
        a: {
          en: 'Yes. Each location is its own account, so your AI drafts a version for each one you pick and they go out together, one post per location.',
          es: 'Sí. Cada ubicación es su propia cuenta, así que tu IA prepara una versión para cada una que elijas y salen juntas, un post por ubicación.',
        },
      },
      {
        q: { en: 'Why can\'t my location publish?', es: '¿Por qué no puede publicar mi ubicación?' },
        a: {
          en: 'Google lets only a verified location publish updates. Verify it in your Business Profile first, then publish again from Antwork.',
          es: 'Google solo deja publicar novedades a una ubicación verificada. Verifícala primero en tu Perfil de Empresa y vuelve a publicar desde Antwork.',
        },
        source: { label: 'Google Business Profile Help', href: 'https://support.google.com/business/answer/7107242' },
      },
      {
        q: { en: 'Can I delete an update from Antwork?', es: '¿Puedo borrar una novedad desde Antwork?' },
        a: { en: 'Yes. Delete it in Antwork and choose to remove it from Google Business Profile too, and it leaves your profile.', es: 'Sí. Bórrala en Antwork, elige quitarla también de Google Business Profile y desaparece de tu perfil.' },
      },
      {
        q: { en: 'Does Antwork show views for Google Business Profile posts?', es: '¿Antwork muestra las visualizaciones de las publicaciones de Google Business Profile?' },
        a: { en: 'No. Antwork publishes and deletes updates, but reads no views, clicks or reviews from your profile.', es: 'No. Antwork publica y borra novedades, pero no lee visualizaciones, clics ni reseñas de tu perfil.' },
      },
      FREE_FAQ({ en: 'Is there a free Google Business Profile post scheduler?', es: '¿Hay algún programador gratis para Google Business Profile?' }),
    ],
  },  slack: {
    brand: '#4A154B',
    meta: {
      title: { en: 'Schedule Slack Messages from ChatGPT or Claude | Antwork', es: 'Programa mensajes de Slack desde ChatGPT o Claude | Antwork' },
      description: {
        en: 'Schedule messages to your Slack channels from ChatGPT or Claude. Connect your Slack workspace, pick the channel on each post, approve it, and it goes out on time, as you. Free for {free} accounts.',
        es: 'Programa mensajes en tus canales de Slack desde ChatGPT o Claude. Conecta tu espacio de trabajo de Slack, elige el canal en cada publicación, apruébala y sale a su hora, como tú. Gratis para {free} cuentas.',
      },
    },
    pill: { en: 'Slack message scheduler', es: 'Programador de mensajes de Slack' },
    h1: { en: 'Schedule Slack messages from ChatGPT or Claude.', es: 'Programa mensajes de Slack desde ChatGPT o Claude.' },
    lede: {
      en: 'Connect your Slack workspace, tell your AI what to share, pick the channel and approve the message. It goes out on schedule under your own name, with the images or videos you attach.',
      es: 'Conecta tu espacio de trabajo de Slack, cuéntale a tu IA qué compartir, elige el canal y aprueba el mensaje. Sale a su hora con tu propio nombre, con las imágenes o vídeos que adjuntes.',
    },
    crossLink: {
      line: {
        en: 'This page is about publishing your posts to Slack; to get Antwork\'s drafts, approvals and failed posts in a Slack channel instead, see Slack notifications.',
        es: 'Esta página trata de publicar tus posts en Slack; para recibir en un canal de Slack los borradores, aprobaciones y fallos de Antwork, mira las notificaciones de Slack.',
      },
      href: '/docs/slack',
      label: { en: 'Slack notifications', es: 'Notificaciones de Slack' },
    },
    chat: {
      from: { en: 'You, in Claude', es: 'Tú, en Claude' },
      msg: { en: 'Post the release notes to #announcements in Slack on Friday at 10, with this screenshot.', es: 'Publica las notas de la versión en #announcements de Slack el viernes a las 10, con esta captura.' },
    },
    scene: {
      kind: 'week',
      title: { en: 'Your Slack channels', es: 'Tus canales de Slack' },
      meta: { en: '3 scheduled', es: '3 programados' },
      items: [
        { en: '#announcements: this week\'s release', es: '#announcements: la versión de esta semana' },
        { en: '#general: Friday demo reminder', es: '#general: recordatorio de la demo del viernes' },
        { en: '#launch: the new pricing page', es: '#launch: la nueva página de precios' },
      ],
      toast: { en: 'You approved 3 messages', es: 'Has aprobado 3 mensajes' },
    },
    problem: {
      statement: { en: 'The update your team needs is written. It is just not in Slack yet.', es: 'La novedad que tu equipo necesita ya está escrita. Solo falta que llegue a Slack.' },
      lines: [
        { en: 'The announcement you drafted in ChatGPT, copied into Slack by hand.', es: 'El anuncio que redactaste en ChatGPT, copiado a mano en Slack.' },
        { en: 'A reminder that went out an hour late because you were in a meeting.', es: 'Un recordatorio que salió una hora tarde porque estabas en una reunión.' },
        { en: 'The same news posted to your socials and forgotten in Slack.', es: 'La misma noticia publicada en tus redes y olvidada en Slack.' },
      ],
      turn: { en: 'Antwork sends your Slack messages from the same conversation as the rest of your posts.', es: 'Antwork envía tus mensajes de Slack desde la misma conversación que el resto de tus posts.' },
    },
    how: {
      msg: { en: 'Write the Friday update for #announcements from these notes.', es: 'Escribe la novedad del viernes para #announcements con estas notas.' },
      draft: { en: 'Shipped this week: exports keep your filters, and the dashboard loads faster. Demo on Friday at 4.', es: 'Novedades de esta semana: las exportaciones mantienen tus filtros y el panel carga más rápido. Demo el viernes a las 4.' },
      steps: [
        { title: { en: 'Connect your workspace', es: 'Conecta tu espacio de trabajo' }, body: { en: 'Sign in on Slack\'s own screen and allow Antwork to post as you. Then ask Claude or ChatGPT for the message and name the channel.', es: 'Inicia sesión en la pantalla de Slack y permite que Antwork publique como tú. Luego pide el mensaje a Claude o ChatGPT e indica el canal.' } },
        { title: APPROVE_TITLE, body: { en: 'Antwork does not read your channels\' messages, so share one you liked and your AI follows it. A post goes out when you ask, or on a schedule you set up.', es: 'Antwork no lee los mensajes de tus canales, así que comparte uno que te gustara y tu IA lo sigue. Una publicación sale cuando tú lo pides, o según lo que dejes programado.' } },
        STEP3_DEFAULT,
      ],
    },
    voice: {
      kicker: { en: 'Your tone, from your example', es: 'Tu tono, a partir de tu ejemplo' },
      title: { en: 'Slack messages in your voice, from one example.', es: 'Mensajes de Slack con tu voz, a partir de un ejemplo.' },
      body: {
        en: 'Antwork does not read your Slack channels, so there are no past messages to learn from. Paste one you were happy with and your AI follows its length, its emoji and how you sign off. You keep the edits and the final word.',
        es: 'Antwork no lee tus canales de Slack, así que no hay mensajes anteriores de los que aprender. Pega uno que te convenciera y tu IA sigue su longitud, sus emojis y cómo te despides. Tú haces los cambios y tienes la última palabra.',
      },
      bullet: { en: 'Works for every Slack workspace you connect', es: 'Funciona con cada espacio de trabajo de Slack que conectes' },
      pastLabel: { en: 'The example you shared', es: 'El ejemplo que compartiste' },
      past: { en: 'Hi all 👋 Two things today: the new onboarding doc, and Friday\'s demo moves to 4.', es: 'Hola a todos 👋 Dos cosas hoy: el nuevo documento de bienvenida y la demo del viernes pasa a las 4.' },
      nextLabel: { en: 'New draft', es: 'Nuevo borrador' },
      next: { en: 'Hi all 👋 Two things today: exports keep your filters, and the demo is Friday at 4.', es: 'Hola a todos 👋 Dos cosas hoy: las exportaciones mantienen tus filtros y la demo es el viernes a las 4.' },
    },
    spotlight: {
      kind: 'facts',
      kicker: { en: 'One workspace, any channel', es: 'Un espacio de trabajo, cualquier canal' },
      title: { en: 'Pick the channel on each post. It goes out as you.', es: 'Elige el canal en cada publicación. Sale como tú.' },
      body: {
        en: 'Connect a Slack workspace once and choose the channel each time you post, from the public and private channels you are a member of. A post without a channel goes to the last one you used. Messages carry your own name, not a bot\'s, and text and files arrive as one message.',
        es: 'Conecta un espacio de trabajo de Slack una vez y elige el canal cada vez que publiques, entre los canales públicos y privados de los que eres miembro. Una publicación sin canal va al último que usaste. Los mensajes llevan tu propio nombre, no el de un bot, y el texto y los archivos llegan en un solo mensaje.',
      },
      bullets: [
        { en: 'Up to {items} images and videos per message', es: 'Hasta {items} imágenes y vídeos por mensaje' },
        { en: 'Your text, as you wrote it', es: 'Tu texto, tal como lo escribiste' },
      ],
      card: { en: 'Your Slack message', es: 'Tu mensaje de Slack' },
      rows: [
        { label: { en: 'Connects with', es: 'Se conecta con' }, value: { en: 'Your Slack sign-in', es: 'Tu inicio de sesión en Slack' } },
        { label: { en: 'Posted as', es: 'Publicado como' }, value: { en: 'You', es: 'Tú' } },
        { label: { en: 'Channel', es: 'Canal' }, value: { en: 'Chosen per post', es: 'Elegido en cada publicación' } },
        { label: { en: 'Text', es: 'Texto' }, value: { en: '{chars} characters', es: '{chars} caracteres' } },
        { label: { en: 'Files', es: 'Archivos' }, value: { en: 'Up to {items}, {imageSize} each', es: 'Hasta {items}, de {imageSize} cada uno' } },
      ],
    },
    offer: { en: 'Start with your Slack workspace free. Move to Pro when you post more.', es: 'Empieza con tu espacio de trabajo de Slack gratis. Pásate a Pro cuando publiques más.' },
    final: {
      headline: { en: 'Your next Slack message is one conversation away.', es: 'Tu próximo mensaje de Slack está a una conversación.' },
      sub: { en: 'Connect your workspace, tell your AI what to share, approve the message.', es: 'Conecta tu espacio de trabajo, cuéntale a tu IA qué compartir y aprueba el mensaje.' },
    },
    faq: [
      {
        q: { en: 'Can you schedule a message in Slack?', es: '¿Se puede programar un mensaje en Slack?' },
        a: { en: 'With Antwork, yes: up to {days} days ahead on Free, any time on a paid plan, from ChatGPT, Claude or the web app, next to your other accounts.', es: 'Con Antwork, sí: hasta con {days} días en Free, sin límite en un plan de pago, desde ChatGPT, Claude o la web, junto a tus otras cuentas.' },
      },
      {
        q: { en: 'Do the messages come from a bot?', es: '¿Los mensajes los envía un bot?' },
        a: { en: 'No. You sign in on Slack\'s own screen and allow Antwork to post as you, so each message appears under your name, in channels you are a member of.', es: 'No. Inicias sesión en la pantalla de Slack y permites que Antwork publique como tú, así que cada mensaje aparece con tu nombre, en canales de los que eres miembro.' },
      },
      {
        q: { en: 'How do I choose the channel?', es: '¿Cómo elijo el canal?' },
        a: { en: 'On each post: in the composer, or by naming it to your AI. Antwork lists the public and private channels you are a member of. A post without a channel goes to the last one you used.', es: 'En cada publicación: en el editor, o diciéndoselo a tu IA. Antwork lista los canales públicos y privados de los que eres miembro. Una publicación sin canal va al último que usaste.' },
      },
      {
        q: { en: 'What is the Slack message limit?', es: '¿Cuál es el límite de un mensaje de Slack?' },
        a: { en: 'Slack advises keeping a message to {chars} characters, and Antwork holds every post to that. Up to {items} images or videos go with the text as one message, each at most {imageSize}.', es: 'Slack recomienda que un mensaje no pase de {chars} caracteres, y Antwork ajusta cada publicación a ese límite. Hasta {items} imágenes o vídeos van con el texto en un solo mensaje, de {imageSize} como mucho cada uno.' },
        source: { label: 'Slack: chat.postMessage', href: 'https://docs.slack.dev/reference/methods/chat.postMessage' },
      },
      {
        q: { en: 'Does Antwork read my Slack messages?', es: '¿Antwork lee mis mensajes de Slack?' },
        a: { en: 'No. It lists your channels to offer them on a post, and reads back only the files it uploaded, to link to the message. There are no views or reactions per message in Antwork.', es: 'No. Lista tus canales para ofrecerlos en una publicación y solo vuelve a leer los archivos que subió, para enlazar al mensaje. En Antwork no hay visualizaciones ni reacciones por mensaje.' },
      },
      FREE_FAQ({ en: 'Is there a free Slack message scheduler?', es: '¿Hay algún programador gratis de mensajes de Slack?' }),
    ],
  },

}

/** Shared copy that is the same on every page. */
export const SOCIAL_COMMON = {
  start: { en: 'Start free', es: 'Empieza gratis' },
  reassure: { en: '{free} accounts free · no card', es: '{free} cuentas gratis · sin tarjeta' },
  allPlatforms: { en: 'All platforms', es: 'Todas las plataformas' },
  familiar: { en: 'Sound familiar?', es: '¿Te suena?' },
  howTitle: { en: 'From a sentence to a scheduled week.', es: 'De una frase a una semana programada.' },
  howSub: { en: 'No new app to learn. It works inside ChatGPT, Claude or the Antwork app.', es: 'Sin otra app que aprender. Funciona dentro de ChatGPT, Claude o la app de Antwork.' },
  bestTime: { en: 'Not sure when? See the best times to post on {platform}.', es: '¿No sabes cuándo? Mira las mejores horas para publicar en {platform}.' },
  imageSizes: { en: 'Sizing an image? Every {platform} dimension, drawn to scale.', es: '¿Preparas una imagen? Todas las medidas de {platform}, a escala.' },
  engagement: { en: 'Already posting? Calculate your {platform} engagement rate.', es: '¿Ya publicas? Calcula tu tasa de engagement en {platform}.' },
  counter: { en: 'Writing to the limit? Count {platform} characters as you type.', es: '¿Escribes al límite? Cuenta los caracteres de {platform} mientras escribes.' },
  // The "Go deeper" band: free tools, the MCP roundup, the rules reference.
  deeperKicker: { en: 'Go deeper', es: 'Para profundizar' },
  deeperTitle: { en: 'Free tools and reference for {platform}', es: 'Herramientas gratis y referencia de {platform}' },
  toolKicker: { en: 'Free tool', es: 'Herramienta gratis' },
  toolNames: {
    bestTime: { en: 'Best time to post', es: 'Mejor hora para publicar' },
    counter: { en: 'Character counter', es: 'Contador de caracteres' },
    imageSizes: { en: 'Image size guide', es: 'Guía de tamaños de imagen' },
    engagement: { en: 'Engagement calculator', es: 'Calculadora de engagement' },
  },
  docsKicker: { en: 'Reference', es: 'Referencia' },
  docs: { en: 'Every {platform} limit Antwork checks, from the same rules the publisher enforces.', es: 'Cada límite de {platform} que revisa Antwork, con las mismas reglas que aplica al publicar.' },
  docsLabel: { en: '{platform} in the platform reference', es: '{platform} en la referencia de plataformas' },
  troubleshootKicker: { en: 'Troubleshooting', es: 'Solución de problemas' },
  troubleshoot: { en: 'When a {platform} post fails: what each message means and what to change.', es: 'Cuando falla un post de {platform}: qué significa cada mensaje y qué cambiar.' },
  troubleshootLabel: { en: 'How to fix it', es: 'Cómo arreglarlo' },
  mcpKicker: { en: 'MCP servers compared', es: 'Servidores MCP comparados' },
  mcpLabel: { en: 'Read the comparison', es: 'Leer la comparativa' },
  edit: { en: 'Edit', es: 'Editar' },
  approve: { en: 'Approve', es: 'Aprobar' },
  approveEvery: { en: 'Every post starts as a draft you can edit', es: 'Cada post empieza como un borrador que puedes editar' },
  offerUnit: { en: 'for {free} accounts and {posts} posts a month', es: 'con {free} cuentas y {posts} posts al mes' },
  offerBody: {
    en: 'Pro is ${builderPrice} a month for {builder} accounts, unlimited posts and analytics, and every new account starts with {trial} days of it. No seats, no card to start.',
    es: 'Pro cuesta {builderPrice} $ al mes, con {builder} cuentas, posts ilimitados y analíticas, y cada cuenta nueva empieza con {trial} días de Pro. Sin usuarios que pagar, sin tarjeta para empezar.',
  },
  seePricing: { en: 'See pricing', es: 'Ver precios' },
  faqTitle: { en: 'Scheduling on {platform}, answered', es: 'Programar en {platform}, respondido' },
  postFrom: { en: 'Post to {platform} from…', es: 'Publica en {platform} desde…' },
  allApps: { en: 'All AI agents', es: 'Todos los agentes de IA' },
  alsoWorksWith: { en: 'Also works with', es: 'También funciona con' },
  source: { en: 'Source', es: 'Fuente' },
  postTo: { en: 'Post to', es: 'Publicar en' },
  copy: { en: 'Copy', es: 'Copiar' },
  copied: { en: 'Copied', es: 'Copiado' },
}

/**
 * The `/socials/<segment>` URL segment for a platform key, where it differs
 * from the key. `google_business` is a snake-case key (a Firestore field and
 * the `/api/socials/google_business/...` routes), but the public page is
 * `/socials/google-business-profile`, the product's name as people search it.
 * The route directory carries the segment; the page passes the key.
 */
export const SOCIAL_URL_SLUGS: Readonly<Record<string, string>> = {
  google_business: 'google-business-profile',
}

/** The path of a platform's `/socials` page (no locale prefix). */
export function socialsPath(platform: string): string {
  return `/socials/${SOCIAL_URL_SLUGS[platform] ?? platform}`
}

/** Whether a platform has a `/socials/<platform>` page. */
export function hasSocialsPage(platform: string): platform is SocialSlug {
  return Object.prototype.hasOwnProperty.call(SOCIAL_CONTENT, platform)
}

/** Replace {tokens} with values computed from code. */
export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}
