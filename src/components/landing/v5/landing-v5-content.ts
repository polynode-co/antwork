/**
 * Copy for the landing (antwork.pen "Landing — agentic scheduler, ColdIQ-style").
 *
 * Written for the person the product is for, leading with the job rather than a kind of
 * customer (#2954): one person whose AI runs
 * several accounts across networks, a business's or a page's. The lead is the outcome ("your AI runs your
 * social media"), the category is named the way searchers and AI answers name
 * it ("AI social media manager"), and Claude and Claude Code come before
 * ChatGPT.
 *
 * Same rules as the socials copy: numbers are tokens filled from code, the AI
 * helps and the person approves (it never "writes for you"), and nothing on the
 * page is a metric we did not measure. The example account (Nighthawk Pizza)
 * is labelled as an example wherever it appears as a picture.
 */
import type { L } from '@/components/socials/socials-content'

export const LANDING_V5 = {
  // "Open source" leads the kicker since 2026-12-07 (antwork.pen "OS 2 · Hero").
  kicker: { en: 'Open source · AI social media manager', es: 'Código abierto · Gestor de redes sociales con IA' },
  h1: { en: 'AI that runs your social media', es: 'IA que lleva tus redes sociales' },
  // The words in the H1 that carry the highlighter stroke; must appear in h1 verbatim.
  h1Accent: { en: 'social media', es: 'redes sociales' },
  lede: {
    en: '**Your AI writes the posts.** You approve them. Antwork publishes them to all your accounts.',
    es: '**Tu IA escribe los posts.** Tú los apruebas. Antwork los publica en todas tus cuentas.',
  },
  promptPlaceholder: { en: 'Click to write your own', es: 'Haz clic para escribir el tuyo' },
  start: { en: 'Start for free', es: 'Empieza gratis' },
  publishesTo: { en: 'Publishes to {count} networks', es: 'Publica en {count} redes' },
  worksWith: { en: 'Works with', es: 'Funciona con' },
  anyClient: { en: '+ Any AI agent', es: '+ Cualquier agente de IA' },
  /** The line under the prompt box: the repository, the self-hosting guide, and the hosted version. */
  openSourceLine: {
    repo: { en: 'Open source (AGPL)', es: 'Código abierto (AGPL)' },
    selfHost: { en: 'Self-host', es: 'Alójalo tú' },
    cloud: { en: 'or use the cloud', es: 'o usa la nube' },
  },
  /** The quiet one-liner under the hero's prompt box; the prompt itself is `setupPagePrompt`. */
  setup: {
    lead: { en: 'To set it up, paste this into your AI agent:', es: 'Para configurarlo, pega esto en tu agente de IA:' },
    copy: { en: 'Copy', es: 'Copiar' },
    copied: { en: 'Copied, now paste it into your agent', es: 'Copiado, ahora pégalo en tu agente' },
  },


  /** The hero's prompt chips, each with the prompt it types out. */
  prompts: [
    {
      chip: { en: 'Weekly plan', es: 'Plan semanal' },
      text: {
        en: 'Plan next week for Nighthawk: launch on Friday, a reel on Saturday',
        es: 'Planifica la semana de Nighthawk: lanzamiento el viernes, reel el sábado',
      },
    },
    {
      chip: { en: 'Launch week', es: 'Semana de lanzamiento' },
      text: {
        en: 'Announce the new menu on Instagram, TikTok and Facebook at 19:00 Friday',
        es: 'Anuncia la carta nueva en Instagram, TikTok y Facebook el viernes a las 19:00',
      },
    },
    {
      // One video to three networks from one chat (#2956): it sits beside the
      // Instagram-led launch prompt, which stays ahead of it.
      chip: { en: 'One video, three networks', es: 'Un vídeo, tres redes' },
      text: {
        en: 'Post this video as a YouTube Short, a TikTok and an Instagram Reel',
        es: 'Publica este vídeo como Short de YouTube, TikTok y Reel de Instagram',
      },
    },
    {
      chip: { en: 'Fill the gaps', es: 'Rellena huecos' },
      text: {
        en: 'Which days next week have nothing scheduled? Suggest a post for each',
        es: '¿Qué días de la semana que viene no tienen nada? Propón un post para cada uno',
      },
    },
  ] as { chip: L; text: L }[],

  /** The product shot: one request, the steps the agent took, the week it queued. */
  shot: {
    chatTitle: { en: 'Nighthawk Pizza · next week', es: 'Nighthawk Pizza · próxima semana' },
    chat: { en: 'Chat', es: 'Chat' },
    request: {
      en: 'Plan next week for Nighthawk Pizza: the Bites launch on Friday, a behind-the-scenes on Tuesday and a reel for the weekend. Our usual tone.',
      es: 'Planifica la próxima semana de Nighthawk Pizza: el lanzamiento de las Bites el viernes, un making-of el martes y un reel para el finde. Con nuestro tono de siempre.',
    },
    stepRead: { en: 'Read your recent posts', es: 'Ha leído tus últimos posts' },
    stepReadMeta: { en: '6 accounts', es: '6 cuentas' },
    reply: {
      en: "Here's a draft for each account, starting from how that account already posts. Have a look, then I'll put them on next week's calendar.",
      es: 'Aquí tienes un borrador para cada cuenta, partiendo de cómo publica ya cada una. Échales un vistazo y los pongo en el calendario de la semana.',
    },
    stepDrafted: { en: 'Drafted 9 posts', es: '9 borradores' },
    stepChecked: { en: "Checked every network's rules", es: 'Reglas de cada red revisadas' },
    stepScheduling: { en: 'Scheduling', es: 'Programando' },
    approve: {
      en: 'Looks good. Move the X teaser to 13:00 and schedule them.',
      es: 'Me gustan. Pasa el adelanto de X a las 13:00 y prográmalos.',
    },
    stepUpdated: { en: 'Moved the X teaser to 13:00', es: 'Adelanto de X movido a las 13:00' },
    stepScheduled: { en: 'Scheduled 7 posts', es: '7 posts programados' },
    done: {
      en: 'Done. 7 posts are on next week’s calendar. TikTok and YouTube need the reel: attach it here and I’ll schedule them too.',
      es: 'Hecho. 7 posts ya están en el calendario de la semana. TikTok y YouTube necesitan el reel: adjúntalo aquí y los programo también.',
    },
    attach: { en: "Here's the reel.", es: 'Aquí tienes el reel.' },
    stepMedia: { en: 'Attached the reel to TikTok and YouTube', es: 'Reel adjuntado a TikTok y YouTube' },
    stepScheduledMore: { en: 'Scheduled 2 more posts', es: '2 posts más programados' },
    final: { en: 'All 9 posts are scheduled for next week.', es: 'Los 9 posts están programados para la próxima semana.' },
    badgeAll: { en: '9 scheduled', es: '9 programados' },
    draft: { en: 'Draft', es: 'Borrador' },
    badgeDrafting: { en: 'Drafting', es: 'Preparando' },
    badgeDrafts: { en: '9 drafts', es: '9 borradores' },
    badgeDone: { en: '7 scheduled · 2 need video', es: '7 programados · 2 sin vídeo' },
    xMovedTo: { en: 'Thu 29 · 13:00', es: 'jue 29 · 13:00' },
    input: { en: 'Ask your agent to plan, draft or reschedule…', es: 'Pide a tu agente que planifique, prepare o reprograme…' },
    tableTitle: { en: 'Next week', es: 'Próxima semana' },
    tableCount: { en: '9 posts', es: '9 posts' },
    badge: { en: 'Scheduling', es: 'Programando' },
    colWhen: { en: 'When', es: 'Cuándo' },
    colAccount: { en: 'Account', es: 'Cuenta' },
    colPost: { en: 'Post', es: 'Post' },
    colStatus: { en: 'Status', es: 'Estado' },
    scheduled: { en: 'Scheduled', es: 'Programado' },
    needsVideo: { en: 'Needs video', es: 'Falta vídeo' },
    rows: [
      { when: { en: 'Mon 26 · 09:00', es: 'lun 26 · 09:00' }, platform: 'linkedin', post: { en: 'Hiring: two pizzaioli', es: 'Buscamos dos pizzaioli' }, status: 'scheduled' },
      { when: { en: 'Tue 27 · 19:00', es: 'mar 27 · 19:00' }, platform: 'instagram', post: { en: 'Behind the dough: 48 hours', es: 'La masa por dentro: 48 horas' }, status: 'scheduled' },
      { when: { en: 'Tue 27 · 19:00', es: 'mar 27 · 19:00' }, platform: 'facebook', post: { en: 'Why we let the dough wait', es: 'Por qué dejamos reposar la masa' }, status: 'scheduled' },
      { when: { en: 'Thu 29 · 12:00', es: 'jue 29 · 12:00' }, platform: 'x', post: { en: 'Tomorrow. 19:00. Both kitchens.', es: 'Mañana. 19:00. Los dos locales.' }, status: 'scheduled' },
      { when: { en: 'Fri 30 · 19:00', es: 'vie 30 · 19:00' }, platform: 'instagram', post: { en: 'Nighthawk Bites are here 🍕', es: 'Llegan las Nighthawk Bites 🍕' }, status: 'scheduled' },
      { when: { en: 'Fri 30 · 19:00', es: 'vie 30 · 19:00' }, platform: 'tiktok', post: { en: 'The first bite, in slow motion', es: 'El primer bocado, a cámara lenta' }, status: 'needsVideo' },
      { when: { en: 'Fri 30 · 19:00', es: 'vie 30 · 19:00' }, platform: 'facebook', post: { en: 'Launch day, both addresses', es: 'Día de lanzamiento, las dos direcciones' }, status: 'scheduled' },
      { when: { en: 'Sat 31 · 13:00', es: 'sáb 31 · 13:00' }, platform: 'youtube', post: { en: 'Spicy honey pour (Short)', es: 'Miel picante (Short)' }, status: 'needsVideo' },
      { when: { en: 'Sun 1 · 11:00', es: 'dom 1 · 11:00' }, platform: 'pinterest', post: { en: 'Spicy honey pizza', es: 'Pizza con miel picante' }, status: 'scheduled' },
    ] as { when: L; platform: string; post: L; status: 'scheduled' | 'needsVideo' }[],
  },

  where: {
    label: { en: 'Where you work', es: 'Donde trabajas' },
    title: { en: 'Meet your agent where you work', es: 'Tu agente, donde ya trabajas' },
    sub: {
      en: 'The same Antwork account in your terminal, your chat app and the web app. **Connect once, post from any of them.**',
      es: 'La misma cuenta de Antwork en tu terminal, tu app de chat y la app web. **Conecta una vez y publica desde cualquiera.**',
    },
    tabs: [
      { id: 'terminal', name: { en: 'Terminal', es: 'Terminal' }, body: { en: 'Add Antwork to Claude Code, Codex or any CLI agent you already use.', es: 'Añade Antwork a Claude Code, Codex o cualquier agente de terminal que ya uses.' } },
      { id: 'chat', name: { en: 'Chat', es: 'Chat' }, body: { en: 'Connect it to Claude or ChatGPT and plan the week in the conversation.', es: 'Conéctalo a Claude o ChatGPT y planifica la semana en la conversación.' } },
      { id: 'web', name: { en: 'Web app', es: 'App web' }, body: { en: 'Open anything your agent drafted in the Antwork composer: see it as each network will, edit it, pick the time.', es: 'Abre lo que haya preparado tu agente en el editor de Antwork: míralo como lo verá cada red, edítalo y elige la hora.' } },
    ] as { id: 'terminal' | 'chat' | 'web'; name: L; body: L }[],
    request: {
      en: 'Plan next week for Nighthawk: the Bites launch Friday 19:00 on Instagram, TikTok and Facebook, a teaser on X Thursday, the reel on YouTube Shorts Saturday.',
      es: 'Planifica la semana de Nighthawk: las Bites salen el viernes a las 19:00 en Instagram, TikTok y Facebook, un adelanto en X el jueves y el reel en YouTube Shorts el sábado.',
    },
    callContext: { en: '15 recent posts per account, for each one’s voice', es: '15 posts recientes por cuenta, para el tono de cada una' },
    callCampaign: { en: '6 drafts, one per account', es: '6 borradores, uno por cuenta' },
    callSchedule: { en: 'scheduled · TikTok and YouTube wait for the video', es: 'programado · TikTok y YouTube esperan el vídeo' },
    done: { en: "Done. Attach the reel and I'll schedule TikTok and YouTube too.", es: 'Hecho. Adjunta el reel y programo también TikTok y YouTube.' },
    mediaResult: { en: 'reel attached to TikTok and YouTube', es: 'reel adjuntado a TikTok y YouTube' },
    moreResult: { en: 'TikTok and YouTube scheduled', es: 'TikTok y YouTube programados' },
    allDone: { en: 'All 5 posts are scheduled.', es: 'Los 5 posts están programados.' },
    followUp: { en: "Here's the reel: ~/Videos/bites-reel.mp4", es: 'Aquí está el reel: ~/Videos/bites-reel.mp4' },
    send: { en: 'click or press enter to send', es: 'haz clic o pulsa enter para enviar' },
    webPostTo: { en: 'Post to', es: 'Publicar en' },
    webCount: { en: '3 of 6 selected', es: '3 de 6 seleccionadas' },
    webDraft: {
      en: 'New on the menu: Nighthawk Bites 🍕🔥 Crispy edges, spicy honey, 12.50€. From Friday at both kitchens.',
      es: 'Nuevo en la carta: Nighthawk Bites 🍕🔥 Bordes que crujen, miel picante, 12,50€. Desde el viernes en los dos locales.',
    },
    webPreview: { en: 'Preview', es: 'Vista previa' },
    webWhen: { en: 'Fri 30 · 19:00', es: 'vie 30 · 19:00' },
    webSchedule: { en: 'Schedule 3 posts', es: 'Programar 3 posts' },
    webScheduledToast: { en: '3 posts scheduled for Fri 30 · 19:00', es: '3 posts programados para el vie 30 · 19:00' },
    webScheduledBtn: { en: 'Scheduled', es: 'Programado' },
    webLikes: { en: 'Be the first to like this', es: 'Sé el primero en indicar que te gusta' },
    chatInput: { en: 'Reply to Claude…', es: 'Responde a Claude…' },
    chatPanel: {
      request: {
        en: "Draft this week's launch posts for Instagram, X and TikTok. Our usual tone.",
        es: 'Prepara los posts del lanzamiento de esta semana para Instagram, X y TikTok. Con nuestro tono de siempre.',
      },
      readMeta: { en: '3 accounts', es: '3 cuentas' },
      intro: {
        en: "I read your last posts on each account. Here are three drafts, each in that account's voice:",
        es: 'He leído tus últimos posts en cada cuenta. Aquí tienes tres borradores, cada uno con la voz de esa cuenta:',
      },
      drafts: [
        {
          platform: 'instagram',
          name: 'Instagram',
          limit: 2200,
          text: {
            en: 'New on the menu: Nighthawk Bites 🍕🔥 Crispy edges, spicy honey. From Friday at both kitchens.',
            es: 'Nuevo en la carta: Nighthawk Bites 🍕🔥 Bordes que crujen y miel picante. Desde el viernes en los dos locales.',
          },
        },
        {
          platform: 'x',
          name: 'X',
          limit: 280,
          text: {
            en: 'Tomorrow. 19:00. Both kitchens. Spicy honey on pizza: genius or a crime?',
            es: 'Mañana. 19:00. Los dos locales. Miel picante en la pizza: ¿genialidad o delito?',
          },
        },
        {
          platform: 'tiktok',
          name: 'TikTok',
          limit: 2200,
          text: { en: 'POV: the first bite 🔥 #valencia #pizza', es: 'POV: el primer bocado 🔥 #valencia #pizza' },
        },
      ] as { platform: string; name: string; limit: number; text: L }[],
      needsVideo: { en: 'needs video', es: 'falta vídeo' },
      open: { en: 'Open in Antwork', es: 'Abrir en Antwork' },
      approve: { en: 'Perfect. Schedule them for Friday at 19:00.', es: 'Perfecto. Prográmalos para el viernes a las 19:00.' },
      done: {
        en: "Instagram and X are scheduled for Friday at 19:00. TikTok needs the video: attach it here and I'll schedule it too.",
        es: 'Instagram y X están programados para el viernes a las 19:00. TikTok necesita el vídeo: adjúntalo aquí y lo programo también.',
      },
      attach: { en: "Here's the video.", es: 'Aquí tienes el vídeo.' },
      final: { en: 'All three are scheduled for Friday at 19:00.', es: 'Los tres están programados para el viernes a las 19:00.' },
      scheduled: { en: 'Scheduled · Fri 19:00', es: 'Programado · vie 19:00' },
    },
    webCopyFor: { en: 'Copy for', es: 'Texto para' },
    webShared: { en: 'Shared', es: 'Común' },
  },

  postFromAi: {
    label: { en: 'Post from your AI', es: 'Publica desde tu IA' },
    title: { en: 'Post from the AI you already use', es: 'Publica desde la IA que ya usas' },
    sub: {
      en: 'Pick your assistant to see how it connects and what to ask it. It reads how each account posts and what performed, so **every draft sounds like you**.',
      es: 'Elige tu asistente para ver cómo se conecta y qué pedirle. Lee cómo publica cada cuenta y qué funcionó, así que **cada borrador suena a ti**.',
    },
    clients: {
      'claude-desktop': { en: 'Add the connector in claude.ai', es: 'Añade el conector en claude.ai' },
      'claude-code': { en: 'One command in your terminal', es: 'Un comando en tu terminal' },
      chatgpt: { en: 'The Antwork app inside ChatGPT', es: 'La app de Antwork dentro de ChatGPT' },
      codex: { en: 'One command in your terminal', es: 'Un comando en tu terminal' },
      cursor: { en: 'One click installs it in Cursor', es: 'Se instala en Cursor con un clic' },
      grok: { en: 'Add the connector in Grok', es: 'Añade el conector en Grok' },
    } as Record<string, L>,
    picker: { en: 'Your AI', es: 'Tu IA' },
    panelTitle: { en: 'Where {client} can post', es: 'Dónde puede publicar {client}' },
    panelSub: {
      en: 'Pick a network to see the setup and what to ask {client}.',
      es: 'Elige una red para ver la configuración y qué pedirle a {client}.',
    },
    setup: { en: 'Set up {client}', es: 'Configura {client}' },
    leafDetail: { en: 'Setup and prompts', es: 'Configuración y prompts' },
    hubDetail: { en: 'Setup on the {client} page', es: 'Configuración en la página de {client}' },
    other: { en: 'Another agent? Any MCP client connects with one URL.', es: '¿Otro agente? Cualquier cliente MCP se conecta con una URL.' },
    otherLink: { en: 'See the MCP docs', es: 'Ver la documentación MCP' },
    live: { en: 'Every post sent through Antwork is counted as it goes out.', es: 'Cada post enviado con Antwork se cuenta al salir.' },
    liveLink: { en: "See today's count", es: 'Ver la cifra de hoy' },
  },
  pricing: {
    fullLink: { en: 'See full pricing & FAQ', es: 'Ver precios y preguntas frecuentes' },
    note: { en: 'You use your own Claude or ChatGPT.', es: 'Usas tu propio Claude o ChatGPT.' },
    noteStrong: { en: 'Antwork never charges for AI.', es: 'Antwork nunca cobra por la IA.' },
  },

  who: {
    label: { en: "Who it's for", es: 'Para quién es' },
    title: { en: 'Built for one person running several accounts', es: 'Para una persona que lleva varias cuentas' },
    sub: {
      en: 'A business or a page, on every network it posts to, from the AI assistant you already use. **No dashboard to learn.**',
      es: 'Un negocio o una página, en todas las redes donde publica, desde el asistente de IA que ya usas. **Sin un panel que aprender.**',
    },
    // antwork.pen "WHO IT'S FOR — alt J: bento": four kinds of customer, each with one thing
    // to ask.
    // They are examples of the one job the section names, not four audiences.
    cards: [
      {
        art: 'content-pages',
        title: { en: 'Content pages', es: 'Páginas de contenido' },
        body: { en: '**Faceless and niche pages**: clips, quotes, stories and explainers, every day.', es: '**Páginas sin cara y temáticas**: clips, frases, historias y explicaciones, cada día.' },
        networks: ['instagram', 'youtube', 'tiktok'],
        ask: { en: "Queue tomorrow's 3 clips, captions like my last posts", es: 'Programa los 3 clips de mañana, con textos como los últimos' },
      },
      {
        art: 'creators',
        title: { en: 'Creators and personal brands', es: 'Creadores y marcas personales' },
        body: { en: '**Creators, coaches and founders** posting as themselves.', es: '**Creadores, coaches y fundadores** que publican en primera persona.' },
        networks: ['instagram', 'linkedin', 'x'],
        ask: { en: "Turn this week's video into a LinkedIn post and a tweet", es: 'Convierte el vídeo de esta semana en un post de LinkedIn y un tweet' },
      },
      {
        art: 'apps',
        title: { en: 'Apps, SaaS and services', es: 'Apps, SaaS y servicios' },
        body: { en: '**Software, studios and consultancies** sharing launches and know-how.', es: '**Software, estudios y consultoras** que comparten lanzamientos y conocimiento.' },
        networks: ['linkedin', 'instagram', 'x'],
        ask: { en: "Announce Tuesday's release on LinkedIn and Instagram", es: 'Anuncia la versión del martes en LinkedIn e Instagram' },
      },
      {
        art: 'shops',
        title: { en: 'Shops and local businesses', es: 'Tiendas y negocios locales' },
        body: { en: '**Product brands, salons, restaurants and studios**, in their own language.', es: '**Marcas de producto, peluquerías, restaurantes y estudios**, en su idioma.' },
        networks: ['instagram', 'facebook', 'pinterest'],
        ask: { en: "Post this week's specials in Spanish, Friday at 19:00", es: 'Publica las ofertas de esta semana, el viernes a las 19:00' },
      },
    ] as { art: 'content-pages' | 'creators' | 'apps' | 'shops'; title: L; body: L; networks: string[]; ask: L }[],
    languages: {
      en: "Posts go out in **English, Spanish, Turkish, Arabic, Indonesian and more**, in each owner's own words.",
      es: 'Los posts salen en **inglés, español, turco, árabe, indonesio y más**, con las palabras de cada dueño.',
    },
    docs: { en: 'Read the docs', es: 'Leer la documentación' },
  },

  networks: {
    label: { en: 'Networks', es: 'Redes' },
    title: { en: 'One connector, every network', es: 'Un conector, todas las redes' },
    sub: {
      en: '**Connect your accounts once.** From then on, the agent you already use drafts, schedules and publishes to any of them.',
      es: '**Conecta tus cuentas una vez.** Desde entonces, el agente que ya usas redacta, programa y publica en cualquiera de ellas.',
    },
    agentsRing: { en: 'Your agent', es: 'Tu agente' },
    networksRing: { en: '{count} networks', es: '{count} redes' },
    // What each network posts, read out with its mark's name.
    formats: {
      instagram: { en: 'Reels, carousels and posts', es: 'Reels, carruseles y posts' },
      tiktok: { en: 'Videos', es: 'Vídeos' },
      facebook: { en: 'Posts and Reels', es: 'Posts y Reels' },
      linkedin: { en: 'Posts, with image or video', es: 'Posts, con imagen o vídeo' },
      youtube: { en: 'Shorts and videos', es: 'Shorts y vídeos' },
      x: { en: 'Posts, 280 characters', es: 'Posts, 280 caracteres' },
      threads: { en: 'Posts, 500 characters', es: 'Posts, 500 caracteres' },
      pinterest: { en: 'Pins, to a board', es: 'Pines, en un tablero' },
      bluesky: { en: 'Posts, 300 characters', es: 'Posts, 300 caracteres' },
    },
    link: { en: 'See every network', es: 'Ver todas las redes' },
  },

  /** Between Networks and FAQ (antwork.pen "OS 3 · Landing"). */
  openSource: {
    label: { en: 'Open source', es: 'Código abierto' },
    title: { en: 'Read every line it runs', es: 'Lee cada línea que ejecuta' },
    // Must appear in `title` verbatim.
    titleAccent: { en: 'every line', es: 'cada línea' },
    sub: {
      en: 'You give Antwork your social accounts, so you can read every line of what it does with them. The code is public under AGPL-3.0: read it, check it, or run your own copy.',
      es: 'Le das a Antwork tus cuentas sociales, así que puedes leer cada línea de lo que hace con ellas. El código es público con licencia AGPL-3.0: léelo, revísalo o ejecuta tu propia copia.',
    },
    points: [
      {
        icon: 'read' as const,
        title: { en: 'Read it', es: 'Léelo' },
        body: {
          en: 'The web app, the MCP server your AI connects to, and every network integration live in one public repo.',
          es: 'La app web, el servidor MCP al que se conecta tu IA y cada integración con las redes están en un repositorio público.',
        },
      },
      {
        icon: 'run' as const,
        title: { en: 'Run it yourself', es: 'Ejecútalo tú' },
        body: {
          en: 'Docker Compose starts the app, the MCP server and the scheduler on your machine. You bring the Firebase project and the network apps.',
          es: 'Docker Compose arranca la app, el servidor MCP y el programador en tu máquina. Tú pones el proyecto de Firebase y las apps de cada red.',
        },
      },
      {
        icon: 'cloud' as const,
        title: { en: 'Or let us run it', es: 'O deja que lo llevemos nosotros' },
        body: {
          en: 'antwork.io is the hosted version of the same code: free for {free} accounts, nothing to install.',
          es: 'antwork.io es la versión alojada del mismo código: gratis para {free} cuentas, sin nada que instalar.',
        },
      },
    ],
    repoDescription: {
      en: 'The social media scheduler your AI runs. Next.js app, FastAPI agent service and MCP server.',
      es: 'El programador de redes sociales que maneja tu IA. App en Next.js, servicio de agente en FastAPI y servidor MCP.',
    },
    terminalCaption: { en: 'Self-host · no cloud account to try it', es: 'Alójalo tú · sin cuenta en la nube para probarlo' },
    terminalCaptionShort: { en: 'Self-host · try it locally', es: 'Alójalo tú · pruébalo en local' },
    copy: { en: 'Copy', es: 'Copiar' },
    copied: { en: 'Copied', es: 'Copiado' },
    guideLink: { en: 'Read the self-hosting guide', es: 'Lee la guía para alojarlo' },
    codeLink: { en: 'View the code on GitHub', es: 'Ver el código en GitHub' },
  },
  faqLabel: { en: 'FAQ', es: 'FAQ' },
  faqTitle: { en: 'Frequently asked questions', es: 'Preguntas frecuentes' },
  faq: [
    {
      q: { en: 'What is Antwork?', es: '¿Qué es Antwork?' },
      a: {
        en: 'The agentic social media scheduler: an AI social media manager that works inside the agent you already use. Through its connector (an MCP server), your agent, for example Claude, Claude Code or ChatGPT, drafts in your voice, schedules and publishes to {networksEn}. A web calendar shows everything it queued, and you approve every post.',
        es: 'El programador de redes sociales agéntico: un gestor de redes sociales con IA que funciona dentro del agente que ya usas. A través de su conector (un servidor MCP), tu agente, por ejemplo Claude, Claude Code o ChatGPT, prepara posts con tu voz, los programa y los publica en {networksEs}. Un calendario web muestra todo lo que ha dejado en cola, y tú apruebas cada post.',
      },
    },
    {
      q: { en: 'Is there an AI agent that posts to all my social media accounts?', es: '¿Hay un agente de IA que publique en todas mis cuentas de redes sociales?' },
      a: {
        en: 'Yes. Connect your accounts to Antwork once, and the AI agent you already use publishes to all of them: several accounts on the same network too, each with its own text, on one calendar. It works with any agent that supports MCP. Nothing goes out until you approve it.',
        es: 'Sí. Conecta tus cuentas a Antwork una vez y el agente de IA que ya usas publica en todas ellas: también en varias cuentas de la misma red, cada una con su propio texto, en un solo calendario. Funciona con cualquier agente compatible con MCP. No sale nada hasta que lo apruebas.',
      },
    },
    {
      q: { en: 'Can my AI post on a schedule without me asking each time?', es: '¿Puede mi IA publicar con un horario sin que se lo pida cada vez?' },
      a: {
        en: 'Yes, with Autopilot. Save a routine in Antwork: which accounts, how often, what to post about, and whether it leaves drafts for your OK, schedules or publishes. Your AI writes each run; Antwork starts it on time with Claude, holds every run to the plan and emails you when one does not happen. Every plan, Free included, keeps as many routines as you like.',
        es: 'Sí, con Piloto automático. Guarda una rutina en Antwork: qué cuentas, cada cuánto, de qué publicar y si deja borradores para tu visto bueno, programa o publica. Tu IA escribe cada ejecución; Antwork la inicia a su hora con Claude, hace que cada ejecución cumpla el plan y te avisa por email cuando una no ocurre. Todos los planes, Free incluido, guardan las rutinas que quieras.',
      },
    },
    {
      // Google's OAuth policy asks the home page to say what the app does
      // with Google user data; this answer is that statement.
      q: { en: 'What does Antwork do with my Google account?', es: '¿Qué hace Antwork con mi cuenta de Google?' },
      a: {
        en: 'If you sign in with Google, Antwork receives your name, email address and profile picture to create your account. If you connect a YouTube channel, it uses the access you grant to upload the videos you schedule, list your channel and its videos, and read their views and watch time for your analytics. It does nothing else with Google data: no ads, no selling, no AI training. The Privacy Policy has the details.',
        es: 'Si inicias sesión con Google, Antwork recibe tu nombre, tu email y tu foto de perfil para crear tu cuenta. Si conectas un canal de YouTube, usa el acceso que concedes para subir los vídeos que programas, listar tu canal y sus vídeos, y leer sus visualizaciones y tiempo de visualización para tus analíticas. No hace nada más con los datos de Google: ni anuncios, ni venta, ni entrenamiento de IA. La Política de privacidad tiene los detalles.',
      },
    },
    {
      q: { en: 'Which agents does it work with?', es: '¿Con qué agentes funciona?' },
      a: {
        en: 'Claude, ChatGPT, Claude Code, Codex, Grok, Antigravity, Gemini CLI, Cursor, VS Code and OpenClaw, plus any client that supports MCP. There is also a web app if you would rather write a post yourself.',
        es: 'Claude, ChatGPT, Claude Code, Codex, Grok, Antigravity, Gemini CLI, Cursor, VS Code y OpenClaw, y cualquier cliente compatible con MCP. También hay una app web si prefieres escribir tú un post.',
      },
    },
    {
      q: { en: 'Does it post on its own, or only draft?', es: '¿Publica solo o solo prepara borradores?' },
      a: {
        en: 'Both, and you decide. Your agent saves drafts first; once you approve, Antwork publishes at the time you pick, up to {days} days ahead on Free (any time on a paid plan), from our servers, even with your laptop closed.',
        es: 'Las dos cosas, y decides tú. Tu agente guarda primero borradores; cuando los apruebas, Antwork los publica a la hora que elijas, hasta {days} días vista en Free (sin límite en un plan de pago), desde nuestros servidores, aunque cierres el portátil.',
      },
    },
    {
      q: { en: 'How does it know how I write?', es: '¿Cómo sabe cómo escribo?' },
      a: {
        en: "Before each draft your agent reads that account's recent posts and how they performed. Nothing is stored as a voice profile, so it follows you as your posts change.",
        es: 'Antes de cada borrador, tu agente lee los últimos posts de esa cuenta y cómo funcionaron. No se guarda ningún perfil de voz, así que te sigue cuando cambian tus posts.',
      },
    },
    {
      q: { en: 'Can I check posts before they go out?', es: '¿Puedo revisar los posts antes de que salgan?' },
      a: {
        en: 'Yes. Every draft has a link to the Antwork composer, where you see it as each network will show it, edit it and pick the time. Nothing is published without your OK.',
        es: 'Sí. Cada borrador tiene un enlace al editor de Antwork, donde lo ves como lo mostrará cada red, lo editas y eliges la hora. No se publica nada sin tu visto bueno.',
      },
    },
    {
      q: { en: 'What does it cost?', es: '¿Cuánto cuesta?' },
      a: {
        en: 'The Free plan covers {free} connected accounts and {posts} posts a month, with no card. Pro is ${builderPrice} a month for {builder} accounts, unlimited posts and analytics; Business is ${businessPrice} a month for {business}; Scale is ${scalePrice} a month for {scale}; Agency is ${agencyPrice} a month for {agency}, with client approvals and client links. Every new account starts with {trial} days of Pro. You use your own AI subscription; Antwork never charges for AI.',
        es: 'El plan Free incluye {free} cuentas conectadas y {posts} posts al mes, sin tarjeta. Pro cuesta {builderPrice} $ al mes, con {builder} cuentas, posts ilimitados y analíticas; Business, {businessPrice} $ al mes con {business}; Scale, {scalePrice} $ al mes con {scale}; Agency, {agencyPrice} $ al mes con {agency}, con aprobaciones del cliente y enlaces de cliente. Cada cuenta nueva empieza con {trial} días de Pro. Usas tu propia suscripción de IA; Antwork nunca cobra por la IA.',
      },
    },
    {
      q: { en: 'Do I need an API key?', es: '¿Necesito una clave de API?' },
      a: {
        en: 'No. Your agent connects with OAuth: you sign in to Antwork once and approve it. API keys exist for the REST API, if you are building your own integration.',
        es: 'No. Tu agente se conecta con OAuth: inicias sesión en Antwork una vez y lo apruebas. Las claves de API existen para la API REST, si construyes tu propia integración.',
      },
    },
    {
      q: { en: 'Does it work in my language?', es: '¿Funciona en mi idioma?' },
      a: {
        en: 'Yes. Your agent drafts in whatever language you and your posts use, and Antwork publishes the text exactly as approved.',
        es: 'Sí. Tu agente prepara los borradores en el idioma que usáis tú y tus posts, y Antwork publica el texto tal como lo apruebas.',
      },
    },
  ] as { q: L; a: L }[],

  final: {
    title: { en: 'Your next week of posts is one prompt away', es: 'Tu próxima semana de posts está a un prompt' },
    sub: {
      en: 'Describe the week. Your agent drafts it with you, and Antwork schedules and publishes it. Free for {free} accounts.',
      es: 'Cuenta cómo es la semana. Tu agente la prepara contigo y Antwork la programa y la publica. Gratis para {free} cuentas.',
    },
  },
  copy: { en: 'Copy the MCP address', es: 'Copiar la dirección MCP' },
  copied: { en: 'Copied', es: 'Copiada' },
}
