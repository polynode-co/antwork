export interface PlatformConfig {
  name: string
  slug: string
  logo: string
  logoInvert?: boolean
  logoUnoptimized?: boolean
  color: string
  title: { en: string; es: string }
  subtitle: { en: string; es: string }
  features: { icon: 'publish' | 'schedule' | 'analytics' | 'ai' | 'media' | 'multi'; title: { en: string; es: string }; description: { en: string; es: string } }[]
  steps: { title: { en: string; es: string }; description: { en: string; es: string } }[]
  specs: { label: { en: string; es: string }; value: string }[]
}

const allPlatforms: PlatformConfig[] = [
  {
    name: 'LinkedIn',
    slug: 'linkedin',
    logo: '/linkedin-logo.svg',
    color: '#0A66C2',
    title: { en: 'publish to linkedin\nwith antwork.', es: 'publica en linkedin\ncon antwork.' },
    subtitle: {
      en: 'schedule posts, track performance, and grow your professional network.\nantwork handles linkedin\'s api so you can focus on your content.',
      es: 'programa publicaciones, analiza rendimiento y haz crecer tu red profesional.\nantwork gestiona la api de linkedin para que te centres en tu contenido.',
    },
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
    title: { en: 'publish to x\nwith antwork.', es: 'publica en x\ncon antwork.' },
    subtitle: {
      en: 'schedule tweets, track engagement, and grow your audience.\nantwork handles x\'s api so you can focus on your content.',
      es: 'programa tweets, analiza engagement y haz crecer tu audiencia.\nantwork gestiona la api de x para que te centres en tu contenido.',
    },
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
    title: { en: 'publish to instagram\nwith antwork.', es: 'publica en instagram\ncon antwork.' },
    subtitle: {
      en: 'schedule posts and reels, track engagement, and grow your visual brand.\nantwork handles instagram\'s api so you can focus on creating.',
      es: 'programa posts y reels, analiza engagement y haz crecer tu marca visual.\nantwork gestiona la api de instagram para que te centres en crear.',
    },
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
    title: { en: 'publish to facebook\nwith antwork.', es: 'publica en facebook\ncon antwork.' },
    subtitle: {
      en: 'schedule posts, track reach, and engage your community.\nantwork handles facebook\'s api so you can focus on your audience.',
      es: 'programa publicaciones, rastrea alcance y conecta con tu comunidad.\nantwork gestiona la api de facebook para que te centres en tu audiencia.',
    },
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
    title: { en: 'publish to youtube\nwith antwork.', es: 'publica en youtube\ncon antwork.' },
    subtitle: {
      en: 'schedule community posts, track performance, and grow your channel.\nantwork handles youtube\'s api so you can focus on your videos.',
      es: 'programa posts de comunidad, analiza rendimiento y haz crecer tu canal.\nantwork gestiona la api de youtube para que te centres en tus vídeos.',
    },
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
    title: { en: 'publish to tiktok\nwith antwork.', es: 'publica en tiktok\ncon antwork.' },
    subtitle: {
      en: 'schedule videos, track views, and grow your tiktok presence.\nantwork handles tiktok\'s api so you can focus on creating.',
      es: 'programa vídeos, rastrea visualizaciones y haz crecer tu presencia en tiktok.\nantwork gestiona la api de tiktok para que te centres en crear.',
    },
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
    title: { en: 'publish to threads\nwith antwork.', es: 'publica en threads\ncon antwork.' },
    subtitle: {
      en: 'schedule posts, join conversations, and grow on threads.\nantwork handles threads\' api so you can focus on engaging.',
      es: 'programa posts, únete a conversaciones y crece en threads.\nantwork gestiona la api de threads para que te centres en conectar.',
    },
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
    title: { en: 'publish to pinterest\nwith antwork.', es: 'publica en pinterest\ncon antwork.' },
    subtitle: {
      en: 'schedule pins, track saves, and drive traffic from pinterest.\nantwork handles pinterest\'s api so you can focus on your visuals.',
      es: 'programa pines, rastrea guardados y genera tráfico desde pinterest.\nantwork gestiona la api de pinterest para que te centres en tus visuales.',
    },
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
