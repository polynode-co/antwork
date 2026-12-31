import type { AutomationLocale } from '@/lib/automation-pages'

/**
 * The "Then ask for anything" band on a leaf page: five cards, each led by one
 * thing to say to the assistant and a picture of what happens next.
 *
 * It replaced two bands on 2026-10-23, "In the chat" (four numbered points
 * beside a chat mock) and "Things to ask" (nine copyable prompts), with the
 * design "C · In the chat, per platform" in antwork.pen. The points became the
 * one-line captions; the prompts became the asks.
 *
 * Every caption is held to what the tools do on that platform:
 * - TikTok shares only public videos with apps (`video.list`), so its voice card reads recent public captions. Its fourth
 *   card stays the calendar. Its third card
 *   is TikTok's per-post privacy, which Antwork never presets
 *   (`src/lib/platforms/tiktok/post-settings.ts`): the assistant asks each
 *   choice in the chat (`tiktok_choices_needed`), or the user sets them in
 *   Antwork.
 * - A LinkedIn profile's history is closed to apps (r_member_social), so only a
 *   Company Page is read from LinkedIn.
 * - Media counts match `platform-rules.json`.
 *
 * `{c}` in any string is the assistant's name.
 */

export type AskMedia =
  | { kind: 'photos'; photos: SamplePhoto[] }
  | { kind: 'pdf-photo'; file: string; pages: string; photo: SamplePhoto }
  | { kind: 'video'; poster: SamplePhoto; vertical: boolean }

export type SamplePhoto = 'soup' | 'risotto' | 'squash' | 'dining' | 'kitchen'

export const samplePhotoSrc = (p: SamplePhoto) => `/automate/sample/${p}.jpg`

interface Ask {
  ask: string
  caption: string
}

export interface AskCards {
  attach: Ask & { media: AskMedia }
  /** `photos`: the account's past posts read back; `text`: text posts, or captions the user pastes. */
  voice: Ask & { past: 'photos' | 'text' }
  third:
    | (Ask & { kind: 'when'; slot: string; thumb: SamplePhoto | null })
    | (Ask & { kind: 'privacy'; who: string; choose: string; toggles: string[] })
  fourth: (Ask & { kind: 'learn' }) | (Ask & { kind: 'rhythm'; slots: [string, string][] })
  /**
   * Finding what is going viral, drawn full width after the first row. Only on
   * networks `fetch_platform_posts` can search (`DISCOVERY_PLATFORMS`), and the
   * caption names the paid plans because Free reads only its own posts.
   */
  viral?: Ask & { headline: string; videos: ViralVideo[]; shared: string[] }
}

export interface ViralVideo {
  photo: SamplePhoto
  title: string
  /** Channel, size and views, already formatted. */
  meta: string
  /** Times above what a channel that size usually gets. */
  score: string
}

const WHEN_EN = "Publish now or give a day and time. It sits in Antwork's calendar, where you can move or cancel it."
const WHEN_ES = 'Publica ya o di día y hora. Queda en el calendario de Antwork, donde puedes moverla o cancelarla.'

export const ASK_CARDS: Record<string, Record<AutomationLocale, AskCards>> = {
  instagram: {
    en: {
      attach: {
        ask: 'Turn these three photos into a carousel for our autumn menu, in our usual voice.',
        caption: "Attach the photos or video in the chat. If {c} can't upload them, the draft links to Antwork with the media picker open.",
        media: { kind: 'photos', photos: ['soup', 'risotto', 'squash'] },
      },
      voice: {
        ask: 'Make it shorter and drop the hashtags.',
        caption: '{c} reads the last 15 posts on the account first, so the draft matches your tone, length and hashtags.',
        past: 'photos',
      },
      third: { kind: 'when', ask: 'Schedule this Reel for Friday at 6pm.', caption: WHEN_EN, slot: 'Friday · 18:00', thumb: 'risotto' },
      fourth: { kind: 'learn', ask: 'Which of my last ten posts did best, and why?', caption: "Antwork pulls each post's numbers from Instagram every few hours." },
    },
    es: {
      attach: {
        ask: 'Convierte estas tres fotos en un carrusel de nuestro menú de otoño, con nuestra voz de siempre.',
        caption: 'Adjunta las fotos o el vídeo en el chat. Si {c} no puede subirlos, el borrador enlaza a Antwork con el selector de medios abierto.',
        media: { kind: 'photos', photos: ['soup', 'risotto', 'squash'] },
      },
      voice: {
        ask: 'Hazlo más corto y quita los hashtags.',
        caption: '{c} lee antes las últimas 15 publicaciones de la cuenta, así que el borrador sigue tu tono, tu extensión y tus hashtags.',
        past: 'photos',
      },
      third: { kind: 'when', ask: 'Programa este Reel para el viernes a las 18:00.', caption: WHEN_ES, slot: 'Viernes · 18:00', thumb: 'risotto' },
      fourth: { kind: 'learn', ask: '¿Cuál de mis últimas diez publicaciones funcionó mejor, y por qué?', caption: 'Antwork trae las cifras de cada publicación desde Instagram cada pocas horas.' },
    },
  },
  linkedin: {
    en: {
      attach: {
        ask: 'Post this menu PDF to our company page as a carousel, with a short intro.',
        caption: 'Profile or company page. Attach images, a video or a PDF; a PDF goes out as a swipeable document post.',
        media: { kind: 'pdf-photo', file: 'autumn-menu.pdf', pages: 'PDF · 6 pages', photo: 'risotto' },
      },
      voice: {
        ask: 'Make the first line a stronger hook.',
        caption: "{c} reads your recent posts first: a Company Page's from LinkedIn, a profile's from what you published through Antwork.",
        past: 'text',
      },
      third: { kind: 'when', ask: 'Schedule it for Tuesday at 8am.', caption: WHEN_EN, slot: 'Tuesday · 08:00', thumb: null },
      fourth: { kind: 'learn', ask: 'Which of my last ten posts got the most comments?', caption: "Antwork pulls each post's numbers from LinkedIn every few hours." },
    },
    es: {
      attach: {
        ask: 'Publica este PDF del menú en la página de empresa como carrusel, con una intro corta.',
        caption: 'Perfil o página de empresa. Adjunta imágenes, un vídeo o un PDF; el PDF sale como documento que se desliza.',
        media: { kind: 'pdf-photo', file: 'menu-otono.pdf', pages: 'PDF · 6 páginas', photo: 'risotto' },
      },
      voice: {
        ask: 'Haz que la primera línea enganche más.',
        caption: '{c} lee antes tus publicaciones recientes: las de una página de empresa desde LinkedIn, las de un perfil desde lo que publicaste con Antwork.',
        past: 'text',
      },
      third: { kind: 'when', ask: 'Prográmala para el martes a las 8:00.', caption: WHEN_ES, slot: 'Martes · 08:00', thumb: null },
      fourth: { kind: 'learn', ask: '¿Cuál de mis últimas diez publicaciones tuvo más comentarios?', caption: 'Antwork trae las cifras de cada publicación desde LinkedIn cada pocas horas.' },
    },
  },
  facebook: {
    en: {
      attach: {
        ask: 'Post these two photos to our Facebook Page with the autumn menu and opening hours.',
        caption: "Pages only, not personal profiles. Attach up to ten photos or one video; Facebook won't mix the two in one post.",
        media: { kind: 'photos', photos: ['soup', 'risotto'] },
      },
      voice: {
        ask: 'Make it friendlier and add the booking link.',
        caption: "{c} reads your Page's last 15 posts first, so the draft keeps your tone and length.",
        past: 'photos',
      },
      third: { kind: 'when', ask: 'Schedule it for Saturday at 11am.', caption: WHEN_EN, slot: 'Saturday · 11:00', thumb: 'soup' },
      fourth: { kind: 'learn', ask: 'Which of my last ten posts did best?', caption: "Antwork pulls each post's numbers from your Page every few hours." },
    },
    es: {
      attach: {
        ask: 'Publica estas dos fotos en nuestra página de Facebook con el menú de otoño y el horario.',
        caption: 'Solo páginas, no perfiles personales. Adjunta hasta diez fotos o un vídeo; Facebook no mezcla las dos cosas en una publicación.',
        media: { kind: 'photos', photos: ['soup', 'risotto'] },
      },
      voice: {
        ask: 'Hazlo más cercano y añade el enlace de reservas.',
        caption: '{c} lee antes las últimas 15 publicaciones de tu página, así que el borrador mantiene tu tono y extensión.',
        past: 'photos',
      },
      third: { kind: 'when', ask: 'Prográmala para el sábado a las 11:00.', caption: WHEN_ES, slot: 'Sábado · 11:00', thumb: 'soup' },
      fourth: { kind: 'learn', ask: '¿Cuál de mis últimas diez publicaciones funcionó mejor?', caption: 'Antwork trae las cifras de cada publicación desde tu página cada pocas horas.' },
    },
  },
  x: {
    en: {
      attach: {
        ask: 'Announce the autumn menu on X with these two photos. Keep it to one line.',
        caption: 'Attach up to four images, a GIF or a video. {c} keeps the text inside the 280 characters X allows.',
        media: { kind: 'photos', photos: ['soup', 'squash'] },
      },
      voice: {
        ask: 'Cut it to one line.',
        caption: '{c} reads your last 15 posts first, so it keeps your length, tone and hashtag habits.',
        past: 'text',
      },
      third: { kind: 'when', ask: 'Schedule it for 9am tomorrow.', caption: WHEN_EN, slot: 'Tomorrow · 09:00', thumb: 'soup' },
      fourth: { kind: 'learn', ask: 'Which of my posts this month got the most replies?', caption: "Antwork reads each post's numbers back from X after it goes out." },
    },
    es: {
      attach: {
        ask: 'Anuncia el menú de otoño en X con estas dos fotos. En una sola línea.',
        caption: 'Adjunta hasta cuatro imágenes, un GIF o un vídeo. {c} deja el texto dentro de los 280 caracteres de X.',
        media: { kind: 'photos', photos: ['soup', 'squash'] },
      },
      voice: {
        ask: 'Déjalo en una línea.',
        caption: '{c} lee antes tus últimas 15 publicaciones, así que mantiene tu extensión, tu tono y cómo usas los hashtags.',
        past: 'text',
      },
      third: { kind: 'when', ask: 'Prográmala para mañana a las 9:00.', caption: WHEN_ES, slot: 'Mañana · 09:00', thumb: 'soup' },
      fourth: { kind: 'learn', ask: '¿Cuál de mis publicaciones de este mes tuvo más respuestas?', caption: 'Antwork lee las cifras de cada publicación desde X después de que salga.' },
    },
  },
  youtube: {
    en: {
      attach: {
        ask: 'Write a title and description for this video of our autumn menu launch.',
        caption: "YouTube needs a video on every post. Attach it in the chat, or add it from the draft's link in Antwork; {c} writes the title and description.",
        media: { kind: 'video', poster: 'dining', vertical: false },
      },
      voice: {
        ask: 'Make the title shorter and more specific.',
        caption: '{c} reads your last 15 videos first, so titles and descriptions sound like your channel.',
        past: 'photos',
      },
      third: { kind: 'when', ask: 'Schedule it for Saturday at 10am.', caption: WHEN_EN, slot: 'Saturday · 10:00', thumb: 'dining' },
      fourth: { kind: 'learn', ask: 'Which of my last ten videos got the most views?', caption: "Antwork pulls each video's numbers from YouTube every few hours." },
      viral: {
        headline: "See what's going viral on YouTube, then make your own version.",
        ask: 'Which recipe videos blew up this week, and what do they have in common? Give me three ideas like them for my channel.',
        caption: "{c} searches YouTube and ranks each video against what a channel that size usually gets, so a small channel's breakout isn't buried under a big channel's ordinary video. Then it drafts ideas from what the winners share, in your voice. On paid plans.",
        videos: [
          { photo: 'risotto', title: 'Risotto in 12 minutes', meta: 'Casa Lucia · 2.1K subscribers · 184K views', score: '8.4×' },
          { photo: 'soup', title: 'My Sunday soup', meta: "Nonna's Table · 9K subscribers · 96K views", score: '5.1×' },
          { photo: 'squash', title: 'Squash, three ways', meta: 'Field Kitchen · 40K subscribers · 310K views', score: '3.7×' },
        ],
        shared: ['A time in the title', 'One pan, no cuts in the first 5 seconds', 'Under a minute'],
      },
    },
    es: {
      attach: {
        ask: 'Escribe el título y la descripción de este vídeo del lanzamiento del menú de otoño.',
        caption: 'YouTube necesita un vídeo en cada publicación. Adjúntalo en el chat o añádelo desde el enlace del borrador en Antwork; {c} escribe el título y la descripción.',
        media: { kind: 'video', poster: 'dining', vertical: false },
      },
      voice: {
        ask: 'Haz el título más corto y más concreto.',
        caption: '{c} lee antes tus últimos 15 vídeos, así que los títulos y las descripciones suenan a tu canal.',
        past: 'photos',
      },
      third: { kind: 'when', ask: 'Prográmalo para el sábado a las 10:00.', caption: WHEN_ES, slot: 'Sábado · 10:00', thumb: 'dining' },
      fourth: { kind: 'learn', ask: '¿Cuál de mis últimos diez vídeos tuvo más visualizaciones?', caption: 'Antwork trae las cifras de cada vídeo desde YouTube cada pocas horas.' },
      viral: {
        headline: 'Descubre qué se está haciendo viral en YouTube y haz tu propia versión.',
        ask: '¿Qué vídeos de recetas han triunfado esta semana y qué tienen en común? Dame tres ideas parecidas para mi canal.',
        caption: '{c} busca en YouTube y compara cada vídeo con lo que suele conseguir un canal de ese tamaño, así el éxito de un canal pequeño no queda enterrado bajo un vídeo normal de uno grande. Después propone ideas a partir de lo que comparten, con tu voz. En los planes de pago.',
        videos: [
          { photo: 'risotto', title: 'Risotto en 12 minutos', meta: 'Casa Lucia · 2,1 K suscriptores · 184 K visualizaciones', score: '8,4×' },
          { photo: 'soup', title: 'Mi sopa del domingo', meta: 'La mesa de la nonna · 9 K suscriptores · 96 K visualizaciones', score: '5,1×' },
          { photo: 'squash', title: 'Calabaza, de tres maneras', meta: 'Field Kitchen · 40 K suscriptores · 310 K visualizaciones', score: '3,7×' },
        ],
        shared: ['Un tiempo en el título', 'Una sola sartén, sin cortes en los primeros 5 segundos', 'Menos de un minuto'],
      },
    },
  },
  tiktok: {
    en: {
      attach: {
        ask: 'Write a caption for this clip of the kitchen prep and post it tonight.',
        caption: "TikTok needs a video or photos on every post. Attach it in the chat, or add it from the draft's link in Antwork.",
        media: { kind: 'video', poster: 'kitchen', vertical: true },
      },
      voice: {
        ask: 'Write it like my last few captions, and shorter.',
        caption: '{c} reads the captions on your recent public videos first, so the draft keeps your tone, length and hashtags.',
        past: 'text',
      },
      third: {
        kind: 'privacy',
        ask: 'Send me the TikTok settings for this draft.',
        caption: 'TikTok asks on every post who can view it and whether comments, duets and stitches are on. You choose, in the chat or in Antwork; nothing is preset.',
        who: 'Who can view this video',
        choose: 'Choose…',
        toggles: ['Comments', 'Duet', 'Stitch'],
      },
      fourth: {
        kind: 'rhythm',
        ask: 'Plan four TikToks for next week, every other day.',
        caption: "{c} lays out the week and tells you what's already queued.",
        slots: [['Monday', '19:00'], ['Wednesday', '19:00'], ['Friday', '19:00'], ['Sunday', '19:00']],
      },
    },
    es: {
      attach: {
        ask: 'Escribe el texto de este clip de la preparación en cocina y publícalo esta noche.',
        caption: 'TikTok necesita un vídeo o fotos en cada publicación. Adjúntalo en el chat o añádelo desde el enlace del borrador en Antwork.',
        media: { kind: 'video', poster: 'kitchen', vertical: true },
      },
      voice: {
        ask: 'Escríbelo como mis últimos textos, y más corto.',
        caption: '{c} lee antes los textos de tus vídeos públicos recientes, así que el borrador mantiene tu tono, tu extensión y tus hashtags.',
        past: 'text',
      },
      third: {
        kind: 'privacy',
        ask: 'Pásame los ajustes de TikTok de este borrador.',
        caption: 'TikTok pregunta en cada publicación quién puede verla y si los comentarios, dúos y stitches están activados. Lo eliges tú, en el chat o en Antwork; nada viene preestablecido.',
        who: 'Quién puede ver este vídeo',
        choose: 'Elige…',
        toggles: ['Comentarios', 'Dúo', 'Stitch'],
      },
      fourth: {
        kind: 'rhythm',
        ask: 'Planifica cuatro TikToks para la semana que viene, uno cada dos días.',
        caption: '{c} organiza la semana y te dice qué hay ya en cola.',
        slots: [['Lunes', '19:00'], ['Miércoles', '19:00'], ['Viernes', '19:00'], ['Domingo', '19:00']],
      },
    },
  },
}
