import type { VerticalContent } from './vertical-page'
import type { L } from '@/components/socials/socials-content'

/**
 * `/for/creators` (#2955, Iker 2026-11-20): the second vertical page, for
 * creators and content pages posting one video to YouTube Shorts, TikTok and
 * Instagram Reels from one chat.
 *
 * It leads with the job, not the segment (#2954): one person running several
 * accounts across networks. Iker's first person, no em dashes. Every number is
 * a `{var}` filled by the route from where it is enforced (plans, platform
 * rules, the scheduler), never typed into the copy.
 */
export const CREATORS_META: { title: L; description: L; crumb: L } = {
  title: {
    en: 'Post to YouTube Shorts, TikTok and Reels from One Chat | Antwork',
    es: 'Publica en YouTube Shorts, TikTok y Reels desde un solo chat | Antwork',
  },
  description: {
    en: 'Schedule one video to YouTube Shorts, TikTok and Instagram Reels from ChatGPT or Claude. Your AI writes each caption, you approve. Free for {free} accounts.',
    es: 'Programa un vídeo en YouTube Shorts, TikTok e Instagram Reels desde ChatGPT o Claude. Tu IA escribe cada texto y tú apruebas. Gratis para {free} cuentas.',
  },
  crumb: { en: 'Creators and content pages', es: 'Creadores y páginas de contenido' },
}

export const CREATORS: VerticalContent = {
  pill: { en: 'For creators and content pages', es: 'Para creadores y páginas de contenido' },
  h1: {
    en: 'One video, posted to YouTube Shorts, TikTok and Reels from one chat.',
    es: 'Un vídeo, publicado en YouTube Shorts, TikTok y Reels desde un solo chat.',
  },
  lede: {
    en: 'I built Antwork for one person running several accounts. For a channel or a content page those are YouTube, TikTok and Instagram: give ChatGPT or Claude the video, approve the caption it writes for each one, and all three go out on schedule.',
    es: 'Hice Antwork para una sola persona que lleva varias cuentas. En un canal o una página de contenido son YouTube, TikTok e Instagram: dale el vídeo a ChatGPT o Claude, aprueba el texto que escribe para cada una y las tres salen a su hora.',
  },
  scene: {
    title: { en: 'One clip, three versions', es: 'Un clip, tres versiones' },
    items: [
      { platform: 'youtube', text: { en: 'Episode 12 clip, as a Short with its own title', es: 'Clip del episodio 12, como Short con su propio título' }, when: { en: 'Tue 17:00', es: 'mar 17:00' } },
      { platform: 'tiktok', text: { en: 'The same clip, with a shorter caption', es: 'El mismo clip, con un texto más corto' }, when: { en: 'Tue 19:00', es: 'mar 19:00' } },
      { platform: 'instagram', text: { en: 'The same clip as a Reel, with your hashtags', es: 'El mismo clip como Reel, con tus hashtags' }, when: { en: 'Wed 12:00', es: 'mié 12:00' } },
    ],
    toast: { en: 'You approved 3 versions', es: 'Has aprobado 3 versiones' },
  },
  problem: {
    statement: {
      en: 'The clip is finished. Then you upload it three times, with three captions, on three screens.',
      es: 'El clip está terminado. Luego lo subes tres veces, con tres textos, en tres pantallas.',
    },
    lines: [
      { en: 'YouTube wants a title, TikTok wants a caption and its settings, Instagram wants hashtags.', es: 'YouTube quiere un título, TikTok un texto y sus ajustes, Instagram los hashtags.' },
      { en: 'One network gets the clip today. The other two get it when you remember.', es: 'Una red recibe el clip hoy. Las otras dos, cuando te acuerdas.' },
      { en: 'With more than one channel or page, every upload is multiplied again.', es: 'Con más de un canal o página, cada subida se multiplica otra vez.' },
    ],
    turn: {
      en: 'So I made it one message to your AI instead of an afternoon of uploads.',
      es: 'Así que lo convertí en un mensaje a tu IA en lugar de una tarde de subidas.',
    },
  },
  howTitle: { en: 'How it works', es: 'Cómo funciona' },
  how: [
    {
      title: { en: 'Connect your accounts', es: 'Conecta tus cuentas' },
      body: {
        en: 'Connect your YouTube channel, your TikTok account and your Instagram account. Run several channels or pages? Connect each one.',
        es: 'Conecta tu canal de YouTube, tu cuenta de TikTok y tu cuenta de Instagram. ¿Llevas varios canales o páginas? Conecta cada uno.',
      },
    },
    {
      title: { en: 'Give your AI the video', es: 'Dale el vídeo a tu IA' },
      body: {
        en: 'Attach the video and add a line about it. Your AI writes one version per network, from how you already write on each account.',
        es: 'Adjunta el vídeo y cuéntale de qué va en una línea. Tu IA escribe una versión por red, a partir de cómo escribes ya en cada cuenta.',
      },
    },
    {
      title: { en: 'Approve and schedule', es: 'Aprueba y programa' },
      body: {
        en: 'A post goes out when you ask, or on a schedule you set up. Each version goes out at the time you pick, up to {days} days ahead on Free, any time on a paid plan.',
        es: 'Una publicación sale cuando tú lo pides, o según lo que dejes programado. Cada versión sale a la hora que elijas, hasta con {days} días en Free, sin límite en un plan de pago.',
      },
    },
  ],
  spotlights: [
    {
      kicker: { en: 'YouTube Shorts', es: 'YouTube Shorts' },
      title: { en: 'Shorts go up as Shorts, with a title that fits.', es: 'Los Shorts se suben como Shorts, con un título que encaja.' },
      body: {
        en: 'A video of {shortsMinutes} minutes or less goes up as a Short, with #Shorts added for you. Your AI reads your recent titles before it writes the new one, keeps it within YouTube\'s {ytTitle} characters, and proposes visibility and category for you to approve.',
        es: 'Un vídeo de {shortsMinutes} minutos o menos se sube como Short, con #Shorts añadido automáticamente. Tu IA lee tus últimos títulos antes de escribir el nuevo, lo mantiene dentro de los {ytTitle} caracteres de YouTube y te propone la visibilidad y la categoría para que las apruebes.',
      },
      bullets: [
        { en: 'Shorts and longer videos on the same channel', es: 'Shorts y vídeos largos en el mismo canal' },
        { en: 'Videos up to {ytSize}', es: 'Vídeos de hasta {ytSize}' },
        { en: 'You decide what goes up', es: 'Tú decides qué se sube' },
      ],
      items: [0],
    },
    {
      kicker: { en: 'TikTok and Instagram Reels', es: 'TikTok e Instagram Reels' },
      title: { en: 'The same clip, written for TikTok and for Reels.', es: 'El mismo clip, escrito para TikTok y para Reels.' },
      body: {
        en: 'One request becomes one post with a version for each network. TikTok gets its own caption and you choose who can see the video, from the options TikTok gives your account. Instagram gets the clip as a Reel with its caption. Each version goes out on its own, so a problem on one network never holds up the others.',
        es: 'Una petición se convierte en un post con una versión para cada red. TikTok recibe su propio texto y tú eliges quién puede ver el vídeo, entre las opciones que TikTok da a tu cuenta. Instagram recibe el clip como Reel con su texto. Cada versión sale por su cuenta, así que un problema en una red nunca frena a las demás.',
      },
      bullets: [
        { en: 'A caption written for each network', es: 'Un texto escrito para cada red' },
        { en: 'You pick each TikTok\'s audience, never your AI', es: 'Tú eliges la audiencia de cada TikTok, nunca tu IA' },
        { en: 'One calendar for every account', es: 'Un calendario para todas las cuentas' },
      ],
      items: [1, 2],
    },
  ],
  examplesTitle: { en: 'What creators ask their AI for', es: 'Lo que los creadores le piden a su IA' },
  examplesSub: {
    en: 'A few requests, as you would type them into ChatGPT or Claude.',
    es: 'Algunas peticiones, tal como las escribirías en ChatGPT o Claude.',
  },
  examples: [
    {
      who: { en: 'Clip channels', es: 'Canales de clips' },
      ask: {
        en: 'Post these five clips from this week\'s episode to Shorts, TikTok and Reels, one a day at 6pm, each with its own title.',
        es: 'Publica estos cinco clips del episodio de esta semana en Shorts, TikTok y Reels, uno al día a las 18:00, cada uno con su título.',
      },
    },
    {
      who: { en: 'Faceless and niche pages', es: 'Páginas sin rostro y de nicho' },
      ask: {
        en: 'Schedule this video on all three accounts tomorrow morning, with captions like my last ones on each.',
        es: 'Programa este vídeo en las tres cuentas mañana por la mañana, con textos como los últimos de cada una.',
      },
    },
    {
      who: { en: 'Channels with long videos', es: 'Canales con vídeos largos' },
      ask: {
        en: 'Upload the full video to YouTube on Thursday at 5pm, and post this teaser to TikTok and Reels an hour before.',
        es: 'Sube el vídeo completo a YouTube el jueves a las 17:00 y publica este avance en TikTok y Reels una hora antes.',
      },
    },
    {
      who: { en: 'Several channels or pages', es: 'Varios canales o páginas' },
      ask: {
        en: 'Send this clip to both of my YouTube channels and both TikTok accounts, with a different caption on each.',
        es: 'Manda este clip a mis dos canales de YouTube y a mis dos cuentas de TikTok, con un texto distinto en cada una.',
      },
    },
  ],
  offerTitle: {
    en: 'Two networks free. All three on Pro.',
    es: 'Dos redes gratis. Las tres con Pro.',
  },
  faqTitle: { en: 'Posting short video everywhere, answered', es: 'Publicar vídeo corto en todas partes, respondido' },
  faq: [
    {
      q: {
        en: 'Can I post the same video to YouTube Shorts, TikTok and Instagram Reels at once?',
        es: '¿Puedo publicar el mismo vídeo en YouTube Shorts, TikTok e Instagram Reels a la vez?',
      },
      a: {
        en: 'Yes. Connect the three accounts in Antwork, give ChatGPT or Claude the video, and it drafts one version per network. You approve them, and Antwork posts each one now or at the time you choose. You can also do it yourself in Antwork\'s editor.',
        es: 'Sí. Conecta las tres cuentas en Antwork, dale el vídeo a ChatGPT o Claude y prepara una versión por red. Tú las apruebas y Antwork publica cada una ahora o a la hora que elijas. También puedes hacerlo tú mismo en el editor de Antwork.',
      },
    },
    {
      q: { en: 'Can I schedule YouTube Shorts?', es: '¿Puedo programar Shorts de YouTube?' },
      a: {
        en: 'Yes. Antwork treats a video of {shortsMinutes} minutes or less as a Short, adds #Shorts, and schedules it like any other upload: up to {days} days ahead on Free, any time on a paid plan.',
        es: 'Sí. Antwork trata un vídeo de {shortsMinutes} minutos o menos como Short, añade #Shorts y lo programa como cualquier otra subida: hasta con {days} días en Free, sin límite en un plan de pago.',
      },
    },
    {
      q: { en: 'Does the AI make or edit my videos?', es: '¿La IA hace o edita mis vídeos?' },
      a: {
        en: 'Antwork does not. You bring the finished video, however you make it. Your AI writes the title and captions, and Antwork schedules and posts them.',
        es: 'Antwork no. Tú traes el vídeo terminado, lo hagas como lo hagas. Tu IA escribe el título y los textos, y Antwork los programa y los publica.',
      },
    },
    {
      q: { en: 'How big can the video be?', es: '¿De qué tamaño puede ser el vídeo?' },
      a: {
        en: 'Up to {ytSize} on YouTube, {tiktokSize} on TikTok and {igSize} on Instagram. Antwork checks each version against its network\'s limits before you schedule it.',
        es: 'Hasta {ytSize} en YouTube, {tiktokSize} en TikTok y {igSize} en Instagram. Antwork revisa cada versión con los límites de su red antes de que la programes.',
      },
    },
    {
      q: { en: 'Can I run more than one channel or page?', es: '¿Puedo llevar más de un canal o página?' },
      a: {
        en: 'Yes. Connect each channel and account, and your AI writes for each one from that account\'s own posts. Free covers {free} accounts, Pro {builder}, Business {business} and Scale {scale}. Antwork posts to {networks} networks in total, Facebook, X and Pinterest among them.',
        es: 'Sí. Conecta cada canal y cada cuenta, y tu IA escribe para cada una a partir de sus propios posts. El plan Free cubre {free} cuentas, Pro {builder}, Business {business} y Scale {scale}. Antwork publica en {networks} redes en total, entre ellas Facebook, X y Pinterest.',
      },
    },
    {
      q: { en: 'How much does it cost?', es: '¿Cuánto cuesta?' },
      a: {
        en: 'Free covers {free} accounts and {posts} posts a month. Pro is ${builderPrice} a month for {builder} accounts and unlimited posts, enough for YouTube, TikTok and Instagram together, and every new account starts with {trial} days of it.',
        es: 'El plan Free cubre {free} cuentas y {posts} posts al mes. Pro cuesta {builderPrice} $ al mes con {builder} cuentas y posts ilimitados, suficiente para YouTube, TikTok e Instagram a la vez, y cada cuenta nueva empieza con {trial} días de prueba.',
      },
    },
  ],
  links: [
    { href: '/socials/youtube', label: 'YouTube' },
    { href: '/socials/tiktok', label: 'TikTok' },
    { href: '/socials/instagram', label: 'Instagram' },
  ],
  final: {
    headline: { en: 'Your next clip can go out everywhere today.', es: 'Tu próximo clip puede salir hoy en todas partes.' },
    sub: {
      en: 'Connect YouTube, TikTok and Instagram, then give your AI the video.',
      es: 'Conecta YouTube, TikTok e Instagram, y dale el vídeo a tu IA.',
    },
  },
}
