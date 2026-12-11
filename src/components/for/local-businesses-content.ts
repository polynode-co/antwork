/**
 * `/for/local-businesses` (#2726, Iker 2026-11-11): restaurants, salons,
 * clinics, gyms and shops posting to Google Business Profile, Instagram and
 * Facebook. Aimed at the demand checked on the issue ("google business profile
 * posts", "social media for restaurants", "how to post on google business
 * profile", "social media scheduler for small business").
 *
 * Iker's first person, no em dashes. Every number is a `{var}` filled by the
 * route from where it is enforced (plans, platform rules, the scheduler),
 * never typed into the copy.
 */
export const LOCAL = {
  meta: {
    title: {
      en: 'Social Media for Local Businesses: Google, Instagram, Facebook | Antwork',
      es: 'Redes sociales para negocios locales: Google, Instagram y Facebook | Antwork',
    },
    description: {
      en: 'Schedule Google Business Profile posts, Instagram and Facebook from ChatGPT or Claude. For restaurants, salons, clinics and shops. Free for {free} accounts.',
      es: 'Programa publicaciones en Google Business Profile, Instagram y Facebook desde ChatGPT o Claude. Para restaurantes, peluquerías, clínicas y tiendas. Gratis para {free} cuentas.',
    },
  },
  crumb: { en: 'Local businesses', es: 'Negocios locales' },
  pill: { en: 'For local businesses', es: 'Para negocios locales' },
  h1: {
    en: 'Social media for local businesses, written by the AI you already use.',
    es: 'Redes sociales para negocios locales, escritas por la IA que ya usas.',
  },
  lede: {
    en: 'I built Antwork for one person running several accounts. For a local business those are your Google Business Profile, Instagram and Facebook: tell ChatGPT or Claude what is new this week, approve the posts, and they go out on schedule.',
    es: 'Hice Antwork para una sola persona que lleva varias cuentas. En un negocio local son tu Google Business Profile, Instagram y Facebook: cuéntale a ChatGPT o Claude qué hay de nuevo esta semana, aprueba los posts y salen a su hora.',
  },
  scene: {
    title: { en: 'This week', es: 'Esta semana' },
    items: [
      { platform: 'google_business', text: { en: 'New weekend hours, both locations', es: 'Nuevo horario de fin de semana, las dos tiendas' }, when: { en: 'Fri 9:00', es: 'vie 9:00' } },
      { platform: 'instagram', text: { en: 'This week\'s specials, with the photo', es: 'Los platos de la semana, con la foto' }, when: { en: 'Mon 11:00', es: 'lun 11:00' } },
      { platform: 'facebook', text: { en: 'Live music on Friday night', es: 'Música en directo el viernes por la noche' }, when: { en: 'Thu 18:00', es: 'jue 18:00' } },
    ],
    toast: { en: 'You approved 3 posts', es: 'Has aprobado 3 posts' },
  },
  problem: {
    statement: {
      en: 'Your customers check Google, Instagram and Facebook before they visit. Most weeks, nobody has time to update them.',
      es: 'Tus clientes miran Google, Instagram y Facebook antes de venir. Casi ninguna semana hay tiempo de actualizarlos.',
    },
    lines: [
      { en: 'The Google listing still shows last month\'s offer.', es: 'La ficha de Google sigue mostrando la oferta del mes pasado.' },
      { en: 'Instagram gets a post when there is a quiet afternoon, which is rarely.', es: 'Instagram recibe un post cuando hay una tarde tranquila, que es casi nunca.' },
      { en: 'Every network wants the same news written a different way.', es: 'Cada red quiere la misma noticia escrita de otra manera.' },
    ],
    turn: {
      en: 'So I made it a short conversation with your AI instead of a weekly chore.',
      es: 'Así que lo convertí en una conversación corta con tu IA en lugar de una tarea semanal.',
    },
  },
  howTitle: { en: 'How it works', es: 'Cómo funciona' },
  how: [
    {
      title: { en: 'Connect your accounts', es: 'Conecta tus cuentas' },
      body: {
        en: 'Connect the Google account that manages your business and pick the locations, then your Instagram business account and your Facebook Page.',
        es: 'Conecta la cuenta de Google que gestiona tu negocio y elige las ubicaciones, y después tu cuenta de empresa de Instagram y tu página de Facebook.',
      },
    },
    {
      title: { en: 'Tell your AI what is new', es: 'Cuéntale a tu IA qué hay de nuevo' },
      body: {
        en: 'Weekend hours, a seasonal menu, a new treatment, a day you are closed. Your AI writes one version per network, in the voice of your past posts.',
        es: 'El horario del fin de semana, un menú de temporada, un tratamiento nuevo, un día que cierras. Tu IA escribe una versión por red, con la voz de tus posts anteriores.',
      },
    },
    {
      title: { en: 'Approve and schedule', es: 'Aprueba y programa' },
      body: {
        en: 'A post goes out when you ask, or on a schedule you set up. Each version goes out at the time you pick, up to {days} days ahead.',
        es: 'Una publicación sale cuando tú lo pides, o según lo que dejes programado. Cada versión sale a la hora que elijas, hasta {days} días antes.',
      },
    },
  ],
  google: {
    kicker: { en: 'Google Business Profile', es: 'Google Business Profile' },
    title: { en: 'Post updates to every location from one message.', es: 'Publica novedades en todas tus ubicaciones con un solo mensaje.' },
    body: {
      en: 'Updates on your Google Business Profile show on your listing in Google Search and Maps, right where people decide whether to come in. Antwork posts them to the locations you pick, with up to {gbpPhotos} photo and {gbpChars} characters each, and flags a post that is too long before you schedule it.',
      es: 'Las novedades de tu Google Business Profile aparecen en tu ficha de Google Search y Maps, justo donde la gente decide si viene. Antwork las publica en las ubicaciones que elijas, con hasta {gbpPhotos} foto y {gbpChars} caracteres cada una, y te avisa antes de programar si un post es demasiado largo.',
    },
    bullets: [
      { en: 'Several locations in one request', es: 'Varias ubicaciones en una sola petición' },
      { en: 'A photo with each update', es: 'Una foto con cada novedad' },
      { en: 'You decide what goes out', es: 'Tú decides qué sale' },
    ],
  },
  social: {
    kicker: { en: 'Instagram and Facebook', es: 'Instagram y Facebook' },
    title: { en: 'The same news, written for Instagram and Facebook.', es: 'La misma noticia, escrita para Instagram y para Facebook.' },
    body: {
      en: 'One request becomes one post with a version for each network. Instagram gets a caption with your photo or video, your Facebook Page gets its own text. Each version goes out on its own, so a problem on one network never holds up the others.',
      es: 'Una petición se convierte en un post con una versión para cada red. Instagram recibe un texto con tu foto o vídeo y tu página de Facebook, el suyo propio. Cada versión sale por su cuenta, así que un problema en una red nunca frena a las demás.',
    },
    bullets: [
      { en: 'A version written for each network', es: 'Una versión escrita para cada red' },
      { en: 'Photos, videos and carousels on Instagram', es: 'Fotos, vídeos y carruseles en Instagram' },
      { en: 'One calendar for all three', es: 'Un calendario para las tres' },
    ],
  },
  examplesTitle: { en: 'What owners ask their AI for', es: 'Lo que los dueños le piden a su IA' },
  examplesSub: {
    en: 'A few requests, as you would type them into ChatGPT or Claude.',
    es: 'Algunas peticiones, tal como las escribirías en ChatGPT o Claude.',
  },
  examples: [
    {
      who: { en: 'Restaurants and cafés', es: 'Restaurantes y cafeterías' },
      ask: {
        en: 'Post this week\'s specials to Google and Instagram on Monday at 11, and Friday\'s live music to Facebook on Thursday evening.',
        es: 'Publica los platos de la semana en Google e Instagram el lunes a las 11, y la música en directo del viernes en Facebook el jueves por la tarde.',
      },
    },
    {
      who: { en: 'Salons and barbers', es: 'Peluquerías y barberías' },
      ask: {
        en: 'Share the three new color looks from these photos on Instagram, and post our December opening hours to Google.',
        es: 'Comparte en Instagram los tres looks de color nuevos de estas fotos y publica en Google el horario de diciembre.',
      },
    },
    {
      who: { en: 'Dental practices and clinics', es: 'Clínicas dentales y consultas' },
      ask: {
        en: 'Tell patients we open on Saturdays this month, on Google and Facebook, with the photo of the front desk.',
        es: 'Avisa a los pacientes de que este mes abrimos los sábados, en Google y Facebook, con la foto de la recepción.',
      },
    },
    {
      who: { en: 'Gyms, studios and shops', es: 'Gimnasios, estudios y tiendas' },
      ask: {
        en: 'Post the new class timetable to Instagram and Facebook on Sunday evening, and add it to both Google locations.',
        es: 'Publica el nuevo horario de clases en Instagram y Facebook el domingo por la tarde, y añádelo a las dos ubicaciones de Google.',
      },
    },
  ],
  offerTitle: {
    en: 'Google and Instagram, free to start.',
    es: 'Google e Instagram, gratis para empezar.',
  },
  faqTitle: { en: 'Local business posting, answered', es: 'Publicar para un negocio local, respondido' },
  faq: [
    {
      q: { en: 'How do I post on Google Business Profile?', es: '¿Cómo publico en Google Business Profile?' },
      a: {
        en: 'Connect the Google account that manages your business in Antwork and pick the locations. Then ask ChatGPT or Claude for the update, approve it, and Antwork posts it to those locations now or at the time you choose. You can also write the post yourself in Antwork\'s editor.',
        es: 'Conecta en Antwork la cuenta de Google que gestiona tu negocio y elige las ubicaciones. Después pídele la novedad a ChatGPT o Claude, apruébala y Antwork la publica en esas ubicaciones ahora o a la hora que elijas. También puedes escribir el post tú mismo en el editor de Antwork.',
      },
    },
    {
      q: { en: 'Can I schedule Google Business Profile posts?', es: '¿Puedo programar publicaciones en Google Business Profile?' },
      a: {
        en: 'Yes, up to {days} days ahead, the same as every network in Antwork. Each update can carry {gbpPhotos} photo and up to {gbpChars} characters.',
        es: 'Sí, hasta {days} días antes, igual que en todas las redes de Antwork. Cada novedad puede llevar {gbpPhotos} foto y hasta {gbpChars} caracteres.',
      },
    },
    {
      q: { en: 'Do I need ChatGPT or Claude?', es: '¿Necesito ChatGPT o Claude?' },
      a: {
        en: 'No, but it is how I designed Antwork. It connects to ChatGPT, Claude and other AI assistants, and they write the posts. Without one, you write them in the web app and Antwork schedules them just the same.',
        es: 'No, pero es como diseñé Antwork. Se conecta a ChatGPT, Claude y otros asistentes de IA, que escriben los posts. Sin ninguno, los escribes en la web y Antwork los programa igual.',
      },
    },
    {
      q: { en: 'Which networks can a local business post to?', es: '¿En qué redes puede publicar un negocio local?' },
      a: {
        en: 'Google Business Profile, Instagram and Facebook are where most local businesses start. Antwork posts to {networks} networks in total, TikTok, LinkedIn and Pinterest among them.',
        es: 'Google Business Profile, Instagram y Facebook son donde empiezan la mayoría de negocios locales. Antwork publica en {networks} redes en total, entre ellas TikTok, LinkedIn y Pinterest.',
      },
    },
    {
      q: { en: 'How much does it cost?', es: '¿Cuánto cuesta?' },
      a: {
        en: 'Free covers {free} accounts and {posts} posts a month, enough for Google and Instagram. Pro is ${builderPrice} a month for {builder} accounts and unlimited posts, and every new account starts with {trial} days of it.',
        es: 'El plan Free cubre {free} cuentas y {posts} posts al mes, suficiente para Google e Instagram. Pro cuesta ${builderPrice} al mes con {builder} cuentas y posts ilimitados, y cada cuenta nueva empieza con {trial} días de prueba.',
      },
    },
  ],
  final: {
    headline: { en: 'Your next update can go out today.', es: 'Tu próxima novedad puede salir hoy.' },
    sub: {
      en: 'Connect your Google Business Profile and Instagram, then tell your AI what is new.',
      es: 'Conecta tu Google Business Profile e Instagram, y cuéntale a tu IA qué hay de nuevo.',
    },
  },
} satisfies Record<string, unknown>
