export interface PlatformConfig {
  name: string
  slug: string
  logo: string
  logoInvert?: boolean
  logoUnoptimized?: boolean
  color: string
  eyebrow: { en: string; es: string }
  title: { en: string; es: string }
  subtitle: { en: string; es: string }
  useCases: UseCase[]
  features: { icon: 'publish' | 'schedule' | 'analytics' | 'ai' | 'media' | 'multi'; title: { en: string; es: string }; description: { en: string; es: string } }[]
  steps: { title: { en: string; es: string }; description: { en: string; es: string } }[]
  specs: { label: { en: string; es: string }; value: string }[]
}

/** A platform-specific AI prompt and the outcome Antwork produces. */
export interface UseCase {
  tag: { en: string; es: string }
  prompt: { en: string; es: string }
  outcome: { en: string; es: string }
}

const allPlatforms: PlatformConfig[] = [
  {
    name: 'LinkedIn',
    slug: 'linkedin',
    logo: '/linkedin-logo.svg',
    color: '#0A66C2',
    eyebrow: { en: 'Antwork × LinkedIn', es: 'Antwork × LinkedIn' },
    title: { en: 'Run LinkedIn from your AI.', es: 'Gestiona LinkedIn desde tu IA.' },
    subtitle: {
      en: 'Long-form thought leadership, hiring posts, weekly recaps. Tell your AI what to ship; Antwork formats, schedules, and publishes — and tracks what each post earned.',
      es: 'Liderazgo de pensamiento, ofertas de empleo, resúmenes semanales. Dile a tu IA qué quieres publicar; Antwork lo formatea, programa y publica — y mide lo que rinde cada post.',
    },
    useCases: [
      {
        tag: { en: 'Thought leadership', es: 'Liderazgo de pensamiento' },
        prompt: { en: '"Turn this rough idea into a LinkedIn post in my voice. No emoji, end with a question."', es: '"Convierte esta idea en un post de LinkedIn con mi voz. Sin emoji, termina con una pregunta."' },
        outcome: { en: 'Antwork drafts a 200-word post that hooks at line one, follows your brand voice, and queues it for review.', es: 'Antwork redacta un post de 200 palabras con un buen gancho, sigue tu voz de marca y lo deja listo para revisar.' },
      },
      {
        tag: { en: 'Hiring', es: 'Reclutamiento' },
        prompt: { en: '"Schedule a hiring post for the senior backend role every Tuesday at 9am for the next month."', es: '"Programa un post sobre la vacante de backend senior cada martes a las 9 los próximos cuatro meses."' },
        outcome: { en: 'Four pre-scheduled posts go live each Tuesday, each one a fresh angle on the same role.', es: 'Cuatro posts programados se publican cada martes, cada uno con un enfoque distinto sobre la misma vacante.' },
      },
      {
        tag: { en: 'Repurpose', es: 'Reutilización' },
        prompt: { en: '"Turn last week\'s blog post into a LinkedIn carousel — 6 slides, the most surprising stat first."', es: '"Convierte el blog de la semana pasada en un carrusel de LinkedIn — 6 slides, el dato más sorprendente primero."' },
        outcome: { en: 'Antwork generates the slides, validates them against LinkedIn\'s carousel specs, and queues with the source link.', es: 'Antwork genera los slides, los valida contra las specs de LinkedIn y los encola con el enlace original.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'direct publishing', es: 'publicación directa' }, description: { en: 'publish text posts, articles, and carousels directly to linkedin pages and profiles via the api.', es: 'publica posts de texto, artículos y carruseles directamente en páginas y perfiles de linkedin vía api.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule posts at optimal times based on your audience\'s activity. queue weeks of content in minutes.', es: 'programa posts en los mejores horarios según la actividad de tu audiencia. planifica semanas de contenido en minutos.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track impressions, reactions, comments, and shares. see what resonates with your professional audience.', es: 'rastrea impresiones, reacciones, comentarios y compartidos. descubre qué conecta con tu audiencia profesional.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate linkedin-optimized copy that matches your brand voice. hooks, thought leadership — all on-brand.', es: 'genera textos optimizados para linkedin que reflejen tu voz de marca. ganchos, liderazgo de pensamiento — todo alineado.' } },
      { icon: 'media', title: { en: 'media support', es: 'soporte multimedia' }, description: { en: 'attach images, videos, and documents. multi-image carousels supported. auto-validates against linkedin\'s media specs.', es: 'adjunta imágenes, vídeos y documentos. carruseles multi-imagen soportados. validación automática contra las specs de linkedin.' } },
      { icon: 'multi', title: { en: 'multi-account', es: 'multi-cuenta' }, description: { en: 'manage personal profiles and company pages from one workspace. cross-post or customize per account.', es: 'gestiona perfiles personales y páginas de empresa desde un workspace. publica cruzado o personaliza por cuenta.' } },
    ],
    steps: [
      { title: { en: 'connect your account', es: 'conecta tu cuenta' }, description: { en: 'authorize your linkedin profile or company page in one click via oauth.', es: 'autoriza tu perfil o página de empresa de linkedin en un clic vía oauth.' } },
      { title: { en: 'create or generate content', es: 'crea o genera contenido' }, description: { en: 'write your own post or let the ai generate linkedin-optimized content using your brand voice.', es: 'escribe tu propio post o deja que la ia genere contenido optimizado para linkedin con tu voz de marca.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'publish now or schedule for the optimal time. antwork handles the linkedin api call and confirms delivery.', es: 'publica ahora o programa para el mejor momento. antwork gestiona la llamada api de linkedin y confirma la entrega.' } },
    ],
    specs: [
      { label: { en: 'max characters', es: 'caracteres máx.' }, value: '3,000' },
      { label: { en: 'images per post', es: 'imágenes por post' }, value: 'up to 20' },
      { label: { en: 'video max length', es: 'duración máx. vídeo' }, value: '10 min' },
      { label: { en: 'supported formats', es: 'formatos soportados' }, value: 'text, image, video, document' },
    ],
  },
  {
    name: 'X',
    slug: 'x',
    logo: '/x-logo.svg',
    logoInvert: true,
    color: '#000000',
    eyebrow: { en: 'Antwork × X', es: 'Antwork × X' },
    title: { en: 'Post on X without leaving your AI.', es: 'Publica en X sin salir de tu IA.' },
    subtitle: {
      en: 'Threads, hot-takes, real-time hooks. Antwork keeps you under 280 characters, splits long takes into threads, and ships them when your audience is awake.',
      es: 'Hilos, hot-takes, ganchos en tiempo real. Antwork te mantiene bajo 280 caracteres, parte ideas largas en hilos y las publica cuando tu audiencia está activa.',
    },
    useCases: [
      {
        tag: { en: 'Thread', es: 'Hilo' },
        prompt: { en: '"Turn this 800-word essay into an X thread — strong hook, one idea per tweet, 7 tweets max."', es: '"Convierte este ensayo de 800 palabras en un hilo de X — buen gancho, una idea por tweet, 7 tweets como máximo."' },
        outcome: { en: 'Antwork drafts the thread, numbers it, validates each tweet under 280 chars, and queues it.', es: 'Antwork redacta el hilo, lo numera, valida cada tweet bajo 280 caracteres y lo encola.' },
      },
      {
        tag: { en: 'Live launch', es: 'Lanzamiento en directo' },
        prompt: { en: '"Schedule launch-day tweets every 30 minutes from 4–6pm — pull from these talking points."', es: '"Programa tweets de lanzamiento cada 30 minutos de 16:00 a 18:00 — usa estos puntos clave."' },
        outcome: { en: 'Five sequential tweets timed to your window, each with the right hashtag and CTA.', es: 'Cinco tweets secuenciales en tu franja horaria, cada uno con el hashtag y CTA correctos.' },
      },
      {
        tag: { en: 'Hot-take', es: 'Hot-take' },
        prompt: { en: '"Quote-tweet this with a sharp counterpoint in our brand voice — keep it under 240 chars."', es: '"Cita este tweet con un contrapunto incisivo en nuestra voz de marca — bajo 240 caracteres."' },
        outcome: { en: 'A draft quote-tweet ready to publish, never above the character limit, never off-brand.', es: 'Un quote-tweet listo para publicar, sin pasarse de caracteres ni salirse de la voz de marca.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'direct publishing', es: 'publicación directa' }, description: { en: 'publish tweets with text, images, videos, and polls directly via the x api.', es: 'publica tweets con texto, imágenes, vídeos y encuestas directamente vía la api de x.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule tweets at peak engagement times. queue threads and campaigns in advance.', es: 'programa tweets en las horas de mayor engagement. planifica hilos y campañas con antelación.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track impressions, likes, retweets, and replies. understand what drives engagement on x.', es: 'rastrea impresiones, likes, retweets y respuestas. entiende qué genera engagement en x.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate concise, punchy tweets that match your voice. optimized for x\'s character limits.', es: 'genera tweets concisos e impactantes con tu voz de marca. optimizado para los límites de caracteres de x.' } },
      { icon: 'media', title: { en: 'media support', es: 'soporte multimedia' }, description: { en: 'attach up to 4 images, gifs, or videos per tweet. auto-validates against x\'s media requirements.', es: 'adjunta hasta 4 imágenes, gifs o vídeos por tweet. validación automática contra los requisitos de medios de x.' } },
      { icon: 'multi', title: { en: 'multi-account', es: 'multi-cuenta' }, description: { en: 'manage multiple x accounts from one workspace. tailor content per audience.', es: 'gestiona múltiples cuentas de x desde un workspace. adapta el contenido por audiencia.' } },
    ],
    steps: [
      { title: { en: 'connect your account', es: 'conecta tu cuenta' }, description: { en: 'authorize your x account in one click via oauth.', es: 'autoriza tu cuenta de x en un clic vía oauth.' } },
      { title: { en: 'create or generate content', es: 'crea o genera contenido' }, description: { en: 'write your tweet or let the ai craft x-optimized content with your brand voice.', es: 'escribe tu tweet o deja que la ia cree contenido optimizado para x con tu voz de marca.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'post now or schedule for later. antwork handles the x api and confirms delivery.', es: 'publica ahora o programa. antwork gestiona la api de x y confirma la entrega.' } },
    ],
    specs: [
      { label: { en: 'max characters', es: 'caracteres máx.' }, value: '280' },
      { label: { en: 'images per post', es: 'imágenes por post' }, value: 'up to 4' },
      { label: { en: 'video max length', es: 'duración máx. vídeo' }, value: '2 min 20s' },
      { label: { en: 'supported formats', es: 'formatos soportados' }, value: 'text, image, gif, video' },
    ],
  },
  {
    name: 'Instagram',
    slug: 'instagram',
    logo: '/Instagram_logo_2022.svg.webp',
    logoUnoptimized: true,
    color: '#E1306C',
    eyebrow: { en: 'Antwork × Instagram', es: 'Antwork × Instagram' },
    title: { en: 'Reels, carousels, captions — from a prompt.', es: 'Reels, carruseles, captions — desde un prompt.' },
    subtitle: {
      en: 'Drop in a clip or a topic; your AI shapes the caption, hashtags, and schedule. Antwork validates aspect ratios, splits carousels, and posts when your audience is on.',
      es: 'Dale un clip o un tema; tu IA arma el caption, los hashtags y la programación. Antwork valida proporciones, separa carruseles y publica cuando tu audiencia está activa.',
    },
    useCases: [
      {
        tag: { en: 'Carousel', es: 'Carrusel' },
        prompt: { en: '"Turn these stats into a 6-slide Instagram carousel — vertical 4:5, brand colors."', es: '"Convierte estos datos en un carrusel de Instagram de 6 slides — vertical 4:5, colores de marca."' },
        outcome: { en: 'Six on-brand slides generated, sized for IG, queued with caption + hashtags.', es: 'Seis slides on-brand generados, dimensionados para IG y encolados con caption y hashtags.' },
      },
      {
        tag: { en: 'Reel', es: 'Reel' },
        prompt: { en: '"Schedule this Reel for 7pm with three caption variants — pick the one with most-saved hooks."', es: '"Programa este Reel para las 19:00 con tres variantes de caption — elige la que use ganchos con más guardados."' },
        outcome: { en: 'Reel queued at 7pm with the highest-performing hook style, hashtags optimized for discovery.', es: 'Reel encolado a las 19:00 con el estilo de gancho que mejor rinde, hashtags optimizados.' },
      },
      {
        tag: { en: 'Cross-post', es: 'Cross-post' },
        prompt: { en: '"Cross-post this to Stories tomorrow morning, with a swipe-up to our launch page."', es: '"Cross-postéalo a Stories mañana por la mañana, con swipe-up a nuestra landing de lanzamiento."' },
        outcome: { en: 'Story drafted with link sticker, scheduled for the next morning slot.', es: 'Story redactada con sticker de link, programada para la franja de la mañana.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'direct publishing', es: 'publicación directa' }, description: { en: 'publish feed posts, carousels, and reels directly to instagram business and creator accounts.', es: 'publica posts del feed, carruseles y reels directamente en cuentas business y de creador de instagram.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule posts at optimal times when your audience is most active on instagram.', es: 'programa posts en los mejores horarios cuando tu audiencia está más activa en instagram.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track likes, comments, saves, and reach. understand what visual content drives engagement.', es: 'rastrea likes, comentarios, guardados y alcance. entiende qué contenido visual genera engagement.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate instagram-optimized captions with hashtags that match your brand voice.', es: 'genera descripciones optimizadas para instagram con hashtags que reflejen tu voz de marca.' } },
      { icon: 'media', title: { en: 'media support', es: 'soporte multimedia' }, description: { en: 'single images, carousels up to 10 slides, and reels. auto-validates aspect ratios and sizes.', es: 'imágenes únicas, carruseles hasta 10 slides y reels. validación automática de proporciones y tamaños.' } },
      { icon: 'multi', title: { en: 'multi-account', es: 'multi-cuenta' }, description: { en: 'manage multiple instagram accounts from one workspace. customize content per brand.', es: 'gestiona múltiples cuentas de instagram desde un workspace. personaliza contenido por marca.' } },
    ],
    steps: [
      { title: { en: 'connect your account', es: 'conecta tu cuenta' }, description: { en: 'authorize your instagram business or creator account via facebook login.', es: 'autoriza tu cuenta business o de creador de instagram vía facebook login.' } },
      { title: { en: 'create or generate content', es: 'crea o genera contenido' }, description: { en: 'upload your media and write captions, or let the ai generate instagram-ready content.', es: 'sube tus medios y escribe descripciones, o deja que la ia genere contenido listo para instagram.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'publish immediately or schedule for the perfect time. antwork handles the instagram api.', es: 'publica inmediatamente o programa para el momento perfecto. antwork gestiona la api de instagram.' } },
    ],
    specs: [
      { label: { en: 'max characters', es: 'caracteres máx.' }, value: '2,200' },
      { label: { en: 'carousel slides', es: 'slides de carrusel' }, value: 'up to 10' },
      { label: { en: 'reels max length', es: 'duración máx. reels' }, value: '15 min' },
      { label: { en: 'supported formats', es: 'formatos soportados' }, value: 'image, carousel, reel' },
    ],
  },
  {
    name: 'Facebook',
    slug: 'facebook',
    logo: '/facebook-logo.svg',
    color: '#1877F2',
    eyebrow: { en: 'Antwork × Facebook', es: 'Antwork × Facebook' },
    title: { en: 'Keep your Facebook page alive while you build.', es: 'Mantén viva tu página de Facebook mientras construyes.' },
    subtitle: {
      en: 'Pages, events, link-shares, longer storytelling. Tell your AI what to announce; Antwork drafts the post, attaches media, and ships when your fans scroll.',
      es: 'Páginas, eventos, enlaces, storytelling largo. Dile a tu IA qué anunciar; Antwork redacta el post, adjunta media y publica cuando tus fans están conectados.',
    },
    useCases: [
      {
        tag: { en: 'Event', es: 'Evento' },
        prompt: { en: '"Announce Friday\'s webinar on our Facebook page — include the registration link and image."', es: '"Anuncia el webinar del viernes en nuestra página de Facebook — incluye link de registro e imagen."' },
        outcome: { en: 'Long-form post with link preview, scheduled for the lunch hour.', es: 'Post de formato largo con preview del enlace, programado para la franja del mediodía.' },
      },
      {
        tag: { en: 'Story', es: 'Story' },
        prompt: { en: '"Write a 4-paragraph customer story for Facebook — warm tone, end with a CTA to book a demo."', es: '"Escribe una historia de cliente en 4 párrafos para Facebook — tono cercano, termina con CTA para agendar demo."' },
        outcome: { en: 'A drafted page post in your voice, with the demo link previewed and queued.', es: 'Un post para la página redactado en tu voz, con preview del enlace de demo y encolado.' },
      },
      {
        tag: { en: 'Cross-post', es: 'Cross-post' },
        prompt: { en: '"Take the LinkedIn post I just shipped and adapt it for Facebook — softer tone, more storytelling."', es: '"Coge el post que acabo de publicar en LinkedIn y adáptalo para Facebook — tono más cálido, más narrativa."' },
        outcome: { en: 'Adapted version drafted, ready to publish or schedule on the same page.', es: 'Versión adaptada lista para publicar o programar en la misma página.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'direct publishing', es: 'publicación directa' }, description: { en: 'publish text posts, photos, videos, and links directly to facebook pages.', es: 'publica posts de texto, fotos, vídeos y enlaces directamente en páginas de facebook.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule posts when your page audience is most active. batch-schedule weeks ahead.', es: 'programa posts cuando la audiencia de tu página está más activa. programa semanas por adelantado.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track reactions, comments, shares, and reach. understand what content drives engagement.', es: 'rastrea reacciones, comentarios, compartidos y alcance. descubre qué contenido genera engagement.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate facebook-optimized posts that match your brand. longer-form content that drives engagement.', es: 'genera posts optimizados para facebook que reflejen tu marca. contenido de formato largo que genera engagement.' } },
      { icon: 'media', title: { en: 'media support', es: 'soporte multimedia' }, description: { en: 'photos, videos, albums, and link previews. auto-validates against facebook\'s media specs.', es: 'fotos, vídeos, álbumes y previsualizaciones de enlaces. validación automática contra las specs de facebook.' } },
      { icon: 'multi', title: { en: 'multi-account', es: 'multi-cuenta' }, description: { en: 'manage multiple facebook pages from one workspace. tailor content per page audience.', es: 'gestiona múltiples páginas de facebook desde un workspace. adapta contenido por audiencia de página.' } },
    ],
    steps: [
      { title: { en: 'connect your page', es: 'conecta tu página' }, description: { en: 'authorize your facebook page in one click via facebook login.', es: 'autoriza tu página de facebook en un clic vía facebook login.' } },
      { title: { en: 'create or generate content', es: 'crea o genera contenido' }, description: { en: 'write your post or let the ai generate facebook-optimized content using your brand voice.', es: 'escribe tu post o deja que la ia genere contenido optimizado para facebook con tu voz de marca.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'publish now or schedule. antwork handles the facebook api and confirms delivery.', es: 'publica ahora o programa. antwork gestiona la api de facebook y confirma la entrega.' } },
    ],
    specs: [
      { label: { en: 'max characters', es: 'caracteres máx.' }, value: '63,206' },
      { label: { en: 'images per post', es: 'imágenes por post' }, value: 'up to 10' },
      { label: { en: 'video max length', es: 'duración máx. vídeo' }, value: '240 min' },
      { label: { en: 'supported formats', es: 'formatos soportados' }, value: 'text, image, video, link' },
    ],
  },
  {
    name: 'YouTube',
    slug: 'youtube',
    logo: '/youtube-logo.svg',
    color: '#FF0000',
    eyebrow: { en: 'Antwork × YouTube', es: 'Antwork × YouTube' },
    title: { en: 'Keep your subscribers warm between drops.', es: 'Mantén calientes a tus suscriptores entre vídeos.' },
    subtitle: {
      en: 'Community posts, polls, premiere teasers, channel updates. Your AI runs the in-between content while you focus on the next video.',
      es: 'Posts de comunidad, encuestas, teasers de premiere, novedades del canal. Tu IA gestiona el contenido entre vídeos mientras tú te centras en el próximo.',
    },
    useCases: [
      {
        tag: { en: 'Poll', es: 'Encuesta' },
        prompt: { en: '"Post a community poll asking subscribers which tutorial they want next — 3 options."', es: '"Publica una encuesta en comunidad preguntando qué tutorial quieren los suscriptores — 3 opciones."' },
        outcome: { en: 'Poll drafted with 3 options, scheduled for the highest-engagement window.', es: 'Encuesta redactada con 3 opciones, programada para la franja de máximo engagement.' },
      },
      {
        tag: { en: 'Premiere teaser', es: 'Teaser de premiere' },
        prompt: { en: '"Drop a community-post teaser 24 hours before tomorrow\'s premiere — link to the watch page."', es: '"Lanza un teaser en comunidad 24 horas antes del premiere de mañana — link a la página de visionado."' },
        outcome: { en: 'Teaser scheduled exactly 24h before, with a thumbnail and the premiere URL.', es: 'Teaser programado 24h antes, con miniatura y URL de premiere.' },
      },
      {
        tag: { en: 'Recurring update', es: 'Recurrente' },
        prompt: { en: '"Schedule a monthly channel update on the first Tuesday at 5pm — pull from this month\'s analytics."', es: '"Programa una actualización mensual del canal el primer martes a las 17:00 — usa los analytics del mes."' },
        outcome: { en: 'Monthly community post auto-templated with last month\'s top moments.', es: 'Post mensual de comunidad templado automáticamente con los mejores momentos del mes.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'community posts', es: 'posts de comunidad' }, description: { en: 'publish community posts with text, images, and polls to engage your youtube subscribers.', es: 'publica posts de comunidad con texto, imágenes y encuestas para conectar con tus suscriptores de youtube.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule community posts at optimal times for your subscriber base.', es: 'programa posts de comunidad en los mejores horarios para tu base de suscriptores.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track likes, comments, and engagement on your community posts.', es: 'rastrea likes, comentarios y engagement en tus posts de comunidad.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate engaging community posts that keep your subscribers active between uploads.', es: 'genera posts de comunidad atractivos que mantengan activos a tus suscriptores entre subidas.' } },
      { icon: 'media', title: { en: 'media support', es: 'soporte multimedia' }, description: { en: 'attach images to community posts. auto-validates against youtube\'s content specs.', es: 'adjunta imágenes a posts de comunidad. validación automática contra las specs de youtube.' } },
      { icon: 'multi', title: { en: 'multi-channel', es: 'multi-canal' }, description: { en: 'manage multiple youtube channels from one workspace. keep all your communities engaged.', es: 'gestiona múltiples canales de youtube desde un workspace. mantén todas tus comunidades activas.' } },
    ],
    steps: [
      { title: { en: 'connect your channel', es: 'conecta tu canal' }, description: { en: 'authorize your youtube channel via google oauth.', es: 'autoriza tu canal de youtube vía google oauth.' } },
      { title: { en: 'create or generate content', es: 'crea o genera contenido' }, description: { en: 'write your community post or let the ai generate engaging content for your subscribers.', es: 'escribe tu post de comunidad o deja que la ia genere contenido atractivo para tus suscriptores.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'publish now or schedule. antwork handles the youtube api and confirms delivery.', es: 'publica ahora o programa. antwork gestiona la api de youtube y confirma la entrega.' } },
    ],
    specs: [
      { label: { en: 'max characters', es: 'caracteres máx.' }, value: '5,000' },
      { label: { en: 'images per post', es: 'imágenes por post' }, value: '1' },
      { label: { en: 'post types', es: 'tipos de post' }, value: 'text, image, video' },
      { label: { en: 'video formats', es: 'formatos de video' }, value: 'MP4, MOV, AVI, WMV, WebM' },
      { label: { en: 'max video size', es: 'tamaño máx. video' }, value: '256 GB' },
      { label: { en: 'requirements', es: 'requisitos' }, value: '500+ subscribers' },
    ],
  },
  {
    name: 'TikTok',
    slug: 'tiktok',
    logo: '/tiktok-logo.svg',
    logoInvert: true,
    color: '#00F2EA',
    eyebrow: { en: 'Antwork × TikTok', es: 'Antwork × TikTok' },
    title: { en: 'TikTok captions, hashtags, and timing — automated.', es: 'Captions, hashtags y timing en TikTok — automatizado.' },
    subtitle: {
      en: 'Drop a video, describe the angle. Antwork writes the hook-first caption, picks niche hashtags, and schedules for the moment your audience is scrolling.',
      es: 'Suelta el vídeo y describe el ángulo. Antwork redacta el caption con gancho, elige hashtags de nicho y lo programa para cuando tu audiencia está scroleando.',
    },
    useCases: [
      {
        tag: { en: 'Caption variants', es: 'Variantes de caption' },
        prompt: { en: '"Generate 3 caption variants for this 30s tutorial — punchy, lower-case, hook in the first 5 words."', es: '"Genera 3 variantes de caption para este tutorial de 30s — directo, en minúsculas, gancho en las primeras 5 palabras."' },
        outcome: { en: 'Three variants ready for A/B testing, all under TikTok\'s caption limit.', es: 'Tres variantes listas para A/B testing, todas dentro del límite de caption de TikTok.' },
      },
      {
        tag: { en: 'Schedule', es: 'Programar' },
        prompt: { en: '"Schedule this video for tonight at 8pm — privacy: public, allow stitches."', es: '"Programa este vídeo para hoy a las 20:00 — privacidad pública, permitir stitches."' },
        outcome: { en: 'Video uploaded via the TikTok API, queued at 8pm with the right privacy/permissions.', es: 'Vídeo subido vía API de TikTok, encolado a las 20:00 con privacidad y permisos correctos.' },
      },
      {
        tag: { en: 'Hashtag research', es: 'Investigación de hashtags' },
        prompt: { en: '"Pick 5 niche hashtags for this video — avoid the saturated #fyp ones."', es: '"Elige 5 hashtags de nicho para este vídeo — evita los saturados como #fyp."' },
        outcome: { en: 'Hashtag set tuned for discovery in your specific niche, not the generic firehose.', es: 'Set de hashtags afinado para tu nicho concreto, sin recurrir al ruido genérico.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'video publishing', es: 'publicación de vídeos' }, description: { en: 'upload and publish videos directly to tiktok via the content posting api.', es: 'sube y publica vídeos directamente en tiktok vía la api de publicación de contenido.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule tiktok posts at peak times when your audience is scrolling.', es: 'programa posts de tiktok en las horas pico cuando tu audiencia está activa.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track views, likes, comments, and shares on your tiktok content.', es: 'rastrea visualizaciones, likes, comentarios y compartidos en tu contenido de tiktok.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate tiktok captions and hashtags optimized for discoverability on the platform.', es: 'genera descripciones y hashtags de tiktok optimizados para la descubribilidad en la plataforma.' } },
      { icon: 'media', title: { en: 'video support', es: 'soporte de vídeo' }, description: { en: 'upload videos in supported formats. auto-validates duration and file size limits.', es: 'sube vídeos en formatos soportados. validación automática de duración y límites de tamaño.' } },
      { icon: 'multi', title: { en: 'multi-account', es: 'multi-cuenta' }, description: { en: 'manage multiple tiktok accounts from one workspace. different brands, one dashboard.', es: 'gestiona múltiples cuentas de tiktok desde un workspace. diferentes marcas, un solo panel.' } },
    ],
    steps: [
      { title: { en: 'connect your account', es: 'conecta tu cuenta' }, description: { en: 'authorize your tiktok account via oauth.', es: 'autoriza tu cuenta de tiktok vía oauth.' } },
      { title: { en: 'upload your video', es: 'sube tu vídeo' }, description: { en: 'upload your video and add a caption, or let the ai generate an optimized description.', es: 'sube tu vídeo y añade una descripción, o deja que la ia genere una descripción optimizada.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'publish now or schedule. antwork handles the tiktok api and confirms delivery.', es: 'publica ahora o programa. antwork gestiona la api de tiktok y confirma la entrega.' } },
    ],
    specs: [
      { label: { en: 'max characters', es: 'caracteres máx.' }, value: '2,200' },
      { label: { en: 'video max length', es: 'duración máx. vídeo' }, value: '10 min' },
      { label: { en: 'video max size', es: 'tamaño máx. vídeo' }, value: '4 GB' },
      { label: { en: 'supported formats', es: 'formatos soportados' }, value: 'video (mp4, webm)' },
    ],
  },
  {
    name: 'Threads',
    slug: 'threads',
    logo: '/threads-white-icon.webp',
    logoInvert: false,
    logoUnoptimized: true,
    color: '#000000',
    eyebrow: { en: 'Antwork × Threads', es: 'Antwork × Threads' },
    title: { en: 'Show up on Threads without context-switching.', es: 'Aparece en Threads sin cambiar de contexto.' },
    subtitle: {
      en: 'Casual, conversational, build-in-public energy. Tell your AI what to share; Antwork keeps it short, on-brand, and scheduled where it lands.',
      es: 'Casual, conversacional, energía build-in-public. Dile a tu IA qué compartir; Antwork lo mantiene corto, on-brand y programado para que llegue.',
    },
    useCases: [
      {
        tag: { en: 'Repurpose', es: 'Reutilizar' },
        prompt: { en: '"Take this LinkedIn post and rewrite it for Threads — half the length, less corporate."', es: '"Coge este post de LinkedIn y reescríbelo para Threads — la mitad de largo, menos corporate."' },
        outcome: { en: 'A native-Threads version under 500 chars, voice tuned for the platform.', es: 'Una versión nativa de Threads bajo 500 caracteres, con la voz afinada para la plataforma.' },
      },
      {
        tag: { en: 'Building in public', es: 'Building in public' },
        prompt: { en: '"Schedule daily build-in-public updates at 11am from these notes — keep them human."', es: '"Programa updates diarios de build-in-public a las 11:00 desde estas notas — que suenen humanos."' },
        outcome: { en: 'Daily Threads queued at 11am, each one a different note framed conversationally.', es: 'Threads diarios encolados a las 11:00, cada uno con una nota distinta y tono conversacional.' },
      },
      {
        tag: { en: 'Reply', es: 'Respuesta' },
        prompt: { en: '"Reply to this trending Threads post with our angle — casual tone, no jargon."', es: '"Responde a este Threads en tendencia con nuestra perspectiva — tono casual, sin jerga."' },
        outcome: { en: 'A draft reply ready to publish into the live conversation.', es: 'Una respuesta lista para publicar dentro de la conversación en directo.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'direct publishing', es: 'publicación directa' }, description: { en: 'publish text posts and media to threads directly via the threads api.', es: 'publica posts de texto y multimedia en threads directamente vía la api de threads.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule threads posts at optimal times for maximum engagement.', es: 'programa posts de threads en los mejores horarios para máximo engagement.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track likes, replies, reposts, and quotes on your threads content.', es: 'rastrea likes, respuestas, reposts y citas en tu contenido de threads.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate conversational, threads-native content that matches your brand voice.', es: 'genera contenido conversacional nativo de threads que refleje tu voz de marca.' } },
      { icon: 'media', title: { en: 'media support', es: 'soporte multimedia' }, description: { en: 'attach images and videos to your threads posts. carousel support included.', es: 'adjunta imágenes y vídeos a tus posts de threads. soporte de carrusel incluido.' } },
      { icon: 'multi', title: { en: 'multi-account', es: 'multi-cuenta' }, description: { en: 'manage multiple threads accounts from one workspace.', es: 'gestiona múltiples cuentas de threads desde un workspace.' } },
    ],
    steps: [
      { title: { en: 'connect your account', es: 'conecta tu cuenta' }, description: { en: 'authorize your threads account via instagram login.', es: 'autoriza tu cuenta de threads vía instagram login.' } },
      { title: { en: 'create or generate content', es: 'crea o genera contenido' }, description: { en: 'write your post or let the ai generate threads-optimized content.', es: 'escribe tu post o deja que la ia genere contenido optimizado para threads.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'publish now or schedule. antwork handles the threads api and confirms delivery.', es: 'publica ahora o programa. antwork gestiona la api de threads y confirma la entrega.' } },
    ],
    specs: [
      { label: { en: 'max characters', es: 'caracteres máx.' }, value: '500' },
      { label: { en: 'images per post', es: 'imágenes por post' }, value: 'up to 10' },
      { label: { en: 'video max length', es: 'duración máx. vídeo' }, value: '5 min' },
      { label: { en: 'supported formats', es: 'formatos soportados' }, value: 'text, image, video, carousel' },
    ],
  },
  {
    name: 'Pinterest',
    slug: 'pinterest',
    logo: '/pinterest-logo.svg',
    color: '#E60023',
    eyebrow: { en: 'Antwork × Pinterest', es: 'Antwork × Pinterest' },
    title: { en: 'Turn evergreen content into Pinterest traffic.', es: 'Convierte contenido evergreen en tráfico desde Pinterest.' },
    subtitle: {
      en: 'Pinterest is search, not feed. Antwork generates pins from your blog posts with SEO-rich titles and descriptions, then schedules them across the right boards.',
      es: 'Pinterest es buscador, no feed. Antwork genera pines desde tus blogs con títulos y descripciones SEO, y los programa en los tableros correctos.',
    },
    useCases: [
      {
        tag: { en: 'Blog → Pins', es: 'Blog → Pines' },
        prompt: { en: '"Generate 5 pin variants from this blog post — different angles, SEO descriptions, vertical 2:3."', es: '"Genera 5 variantes de pin desde este blog — distintos enfoques, descripciones SEO, formato vertical 2:3."' },
        outcome: { en: 'Five pin variants drafted with unique titles, descriptions, and the source URL.', es: 'Cinco variantes de pin con títulos, descripciones únicas y la URL de origen.' },
      },
      {
        tag: { en: 'Drip schedule', es: 'Drip programado' },
        prompt: { en: '"Schedule weekly pins from our top 12 evergreen posts for the next 12 weeks."', es: '"Programa pines semanales desde nuestros 12 posts evergreen para las próximas 12 semanas."' },
        outcome: { en: '12 pins queued, one per week, each linked to its source post for compounding traffic.', es: '12 pines encolados, uno por semana, cada uno enlazado a su post fuente para tráfico acumulado.' },
      },
      {
        tag: { en: 'SEO tune-up', es: 'Optimización SEO' },
        prompt: { en: '"Rewrite this pin\'s title and description with the right keywords for our niche."', es: '"Reescribe el título y la descripción de este pin con las palabras clave correctas para nuestro nicho."' },
        outcome: { en: 'Optimized copy that surfaces in Pinterest search for your target queries.', es: 'Texto optimizado que aparece en la búsqueda de Pinterest para tus consultas objetivo.' },
      },
    ],
    features: [
      { icon: 'publish', title: { en: 'direct publishing', es: 'publicación directa' }, description: { en: 'create and publish pins with images, titles, descriptions, and destination links.', es: 'crea y publica pines con imágenes, títulos, descripciones y enlaces de destino.' } },
      { icon: 'schedule', title: { en: 'smart scheduling', es: 'programación inteligente' }, description: { en: 'schedule pins at optimal times for maximum impressions and saves.', es: 'programa pines en los mejores horarios para máximas impresiones y guardados.' } },
      { icon: 'analytics', title: { en: 'analytics', es: 'analíticas' }, description: { en: 'track impressions, saves, clicks, and outbound traffic from your pins.', es: 'rastrea impresiones, guardados, clics y tráfico saliente de tus pines.' } },
      { icon: 'ai', title: { en: 'ai content generation', es: 'generación de contenido con ia' }, description: { en: 'generate seo-optimized pin titles and descriptions that drive discovery.', es: 'genera títulos y descripciones de pines optimizados para seo que impulsen el descubrimiento.' } },
      { icon: 'media', title: { en: 'image support', es: 'soporte de imágenes' }, description: { en: 'vertical pins, standard pins, and video pins supported. auto-validates aspect ratios.', es: 'pines verticales, estándar y de vídeo soportados. validación automática de proporciones.' } },
      { icon: 'multi', title: { en: 'multi-board', es: 'multi-tablero' }, description: { en: 'publish to different boards from one workspace. organize your pin strategy.', es: 'publica en diferentes tableros desde un workspace. organiza tu estrategia de pines.' } },
    ],
    steps: [
      { title: { en: 'connect your account', es: 'conecta tu cuenta' }, description: { en: 'authorize your pinterest business account via oauth.', es: 'autoriza tu cuenta business de pinterest vía oauth.' } },
      { title: { en: 'create your pin', es: 'crea tu pin' }, description: { en: 'upload an image, add a title and description, or let the ai generate optimized copy.', es: 'sube una imagen, añade título y descripción, o deja que la ia genere textos optimizados.' } },
      { title: { en: 'publish or schedule', es: 'publica o programa' }, description: { en: 'publish now or schedule. antwork handles the pinterest api and confirms delivery.', es: 'publica ahora o programa. antwork gestiona la api de pinterest y confirma la entrega.' } },
    ],
    specs: [
      { label: { en: 'title max chars', es: 'caracteres máx. título' }, value: '100' },
      { label: { en: 'description max', es: 'descripción máx.' }, value: '500' },
      { label: { en: 'recommended ratio', es: 'ratio recomendado' }, value: '2:3' },
      { label: { en: 'supported formats', es: 'formatos soportados' }, value: 'image, video pin' },
    ],
  },
]

export function getPlatformConfig(slug: string): PlatformConfig | undefined {
  return allPlatforms.find((p) => p.slug === slug)
}

export function getOtherPlatforms(currentSlug: string) {
  const others = allPlatforms.filter((p) => p.slug !== currentSlug)
  const logoMap: Record<string, { logo: string; invert?: boolean; unoptimized?: boolean }> = {
    linkedin: { logo: '/linkedin-logo.svg' },
    x: { logo: '/x-logo.svg', invert: true },
    instagram: { logo: '/Instagram_logo_2022.svg.webp', unoptimized: true },
    facebook: { logo: '/facebook-logo.svg' },
    youtube: { logo: '/youtube-logo.svg' },
    tiktok: { logo: '/tiktok-logo.svg', invert: true },
    threads: { logo: '/threads-white-icon.webp', unoptimized: true },
    pinterest: { logo: '/pinterest-logo.svg' },
  }
  return others.map((p) => ({
    name: p.name,
    href: `/socials/${p.slug}` as const,
    ...logoMap[p.slug],
  }))
}

export { allPlatforms }
