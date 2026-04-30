/**
 * Use cases (AI prompts) and FAQs per audience for the /solutions/* pages.
 *
 * Kept here rather than in JSON because each piece of copy is multi-line and
 * paragraph-style; the bilingual JSON files would balloon. Each entry is a
 * { en, es } pair the page resolves at render time.
 */

export interface AudienceUseCase {
  tag: { en: string; es: string }
  prompt: { en: string; es: string }
  outcome: { en: string; es: string }
}

export interface AudienceFaq {
  question: { en: string; es: string }
  answer: { en: string; es: string }
}

export interface AudienceContent {
  eyebrow: { en: string; es: string }
  useCases: AudienceUseCase[]
  faqs: AudienceFaq[]
}

const data: Record<string, AudienceContent> = {
  agencies: {
    eyebrow: { en: 'Antwork for agencies', es: 'Antwork para agencias' },
    useCases: [
      {
        tag: { en: 'Multi-client posting', es: 'Multi-cliente' },
        prompt: { en: '"Schedule the Acme campaign across LinkedIn and Instagram for the next 4 weeks — use Acme\'s brand voice."', es: '"Programa la campaña de Acme en LinkedIn e Instagram para las próximas 4 semanas — usa la voz de marca de Acme."' },
        outcome: { en: 'Antwork picks the Acme workspace, drafts and queues posts for both platforms with the right voice. No tab-switching.', es: 'Antwork selecciona el workspace de Acme, redacta y encola posts en ambas plataformas con la voz correcta. Sin cambiar de pestaña.' },
      },
      {
        tag: { en: 'Approval workflow', es: 'Flujo de aprobación' },
        prompt: { en: '"Draft 5 LinkedIn posts for Acme and mark them as pending review for the client to approve."', es: '"Redacta 5 posts de LinkedIn para Acme y márcalos como pendientes de revisión para que el cliente los apruebe."' },
        outcome: { en: 'Five drafts queued in pending state; the client gets a review link, approves with one click, posts go live on schedule.', es: 'Cinco borradores encolados como pendientes; el cliente recibe un enlace de revisión, aprueba en un clic y los posts salen en su horario.' },
      },
      {
        tag: { en: 'Weekly reporting', es: 'Reporte semanal' },
        prompt: { en: '"Pull engagement numbers across all 12 client accounts and summarize for the Friday client report."', es: '"Saca los datos de engagement de las 12 cuentas de cliente y resume para el reporte del viernes."' },
        outcome: { en: 'Antwork aggregates impressions, clicks, and replies per client and produces a per-client summary you can paste into your weekly deck.', es: 'Antwork agrega impresiones, clics y respuestas por cliente y produce un resumen por cliente listo para pegar en tu informe semanal.' },
      },
    ],
    faqs: [
      {
        question: { en: 'How does Antwork handle different brand voices across clients?', es: '¿Cómo gestiona Antwork las distintas voces de marca de cada cliente?' },
        answer: { en: 'Each client lives in its own workspace with a separate Brand DNA — voice, audience, banned phrases, sample posts. The AI references the active workspace\'s Brand DNA when drafting, so every post sounds like that client (not generic AI).', es: 'Cada cliente vive en su propio workspace con su propio ADN de marca — voz, audiencia, frases prohibidas, ejemplos. La IA usa el ADN del workspace activo al redactar, así cada post suena al cliente (no a IA genérica).' },
      },
      {
        question: { en: 'Can clients review and approve content before it goes live?', es: '¿Pueden los clientes revisar y aprobar contenido antes de que salga?' },
        answer: { en: 'Yes. Drafts can be queued in a "pending review" state and shared with a per-client approval link. Clients see only their own content, approve or comment, and approved posts publish on schedule.', es: 'Sí. Los borradores pueden encolarse como "pendientes de revisión" y compartirse con un enlace de aprobación por cliente. Los clientes solo ven su contenido, aprueban o comentan, y los aprobados se publican en su horario.' },
      },
      {
        question: { en: 'Does pricing scale with the number of clients?', es: '¿El precio escala con el número de clientes?' },
        answer: { en: 'Antwork pricing is per workspace, so it scales linearly with client count. There are also agency tiers with multi-workspace bundles. See the pricing page for details.', es: 'El precio de Antwork es por workspace, así que escala linealmente con el número de clientes. Hay planes de agencia con paquetes multi-workspace. Mira la página de precios para los detalles.' },
      },
      {
        question: { en: 'Can I use Antwork inside my existing AI tool?', es: '¿Puedo usar Antwork dentro de mi IA actual?' },
        answer: { en: 'Yes — Antwork installs as an MCP server in Claude Desktop, Claude Code, Cursor, ChatGPT, and others. You stay in the AI tool you already use; Antwork handles the actual API calls to social platforms.', es: 'Sí — Antwork se instala como servidor MCP en Claude Desktop, Claude Code, Cursor, ChatGPT y otros. Sigues en la IA que ya usas; Antwork gestiona las llamadas API a las plataformas sociales.' },
      },
    ],
  },

  startups: {
    eyebrow: { en: 'Antwork for startups', es: 'Antwork para startups' },
    useCases: [
      {
        tag: { en: 'Build in public', es: 'Build in public' },
        prompt: { en: '"Schedule daily build-in-public updates on X and LinkedIn for the next two weeks — pull from these dev notes."', es: '"Programa updates diarios de build-in-public en X y LinkedIn las próximas dos semanas — usa estas notas de desarrollo."' },
        outcome: { en: 'Fourteen drafts queued, one per weekday on each platform, voice tuned per network. You ship product, Antwork ships the story.', es: 'Catorce borradores encolados, uno por día laborable en cada plataforma, con la voz afinada por red. Tú entregas producto, Antwork entrega la historia.' },
      },
      {
        tag: { en: 'Launch day', es: 'Día de lanzamiento' },
        prompt: { en: '"Coordinate Tuesday\'s Product Hunt launch — X thread at 8am PT, LinkedIn post at 9am, IG carousel at 11am."', es: '"Coordina el lanzamiento de Product Hunt del martes — hilo de X a las 8 PT, post de LinkedIn a las 9, carrusel de IG a las 11."' },
        outcome: { en: 'All three drafts created with platform-native angles, scheduled to the minute, validated against each platform\'s limits.', es: 'Los tres borradores creados con ángulos nativos por plataforma, programados al minuto y validados contra los límites de cada red.' },
      },
      {
        tag: { en: 'Hiring drip', es: 'Drip de reclutamiento' },
        prompt: { en: '"Post the senior engineer role to LinkedIn every Tuesday at 9am for the next month — different angle each week."', es: '"Publica la vacante de ingeniero senior en LinkedIn cada martes a las 9 durante un mes — un ángulo distinto cada semana."' },
        outcome: { en: 'Four scheduled posts, each one framing the same role differently (mission, comp, team, tech stack). Ships even if you forget.', es: 'Cuatro posts programados, cada uno enfocando la vacante de forma distinta (misión, comp, equipo, stack). Salen aunque se te olvide.' },
      },
    ],
    faqs: [
      {
        question: { en: 'Is the free plan enough for an early-stage startup?', es: '¿El plan gratis es suficiente para una startup en fase early?' },
        answer: { en: 'Yes — the free tier covers most pre-PMF needs: connect a few accounts, schedule unlimited posts, use AI generation. You only need a paid plan once you scale beyond the free social account or post limits.', es: 'Sí — el plan gratis cubre la mayoría de necesidades pre-PMF: conectar varias cuentas, programar publicaciones sin límite, usar IA. Solo necesitas un plan pago al superar los límites de cuentas o posts.' },
      },
      {
        question: { en: 'Will it work if I don\'t have a brand voice document yet?', es: '¿Funciona si todavía no tengo un documento de voz de marca?' },
        answer: { en: 'Yes. Paste your website URL on signup and Antwork extracts a starting Brand DNA in 30 seconds — voice, audience, tone, banned words. Refine it as you learn what works.', es: 'Sí. Pega la URL de tu web al registrarte y Antwork extrae un ADN de marca inicial en 30 segundos — voz, audiencia, tono, palabras a evitar. Lo afinas a medida que aprendes qué funciona.' },
      },
      {
        question: { en: 'How is this different from Buffer or Hootsuite?', es: '¿En qué se diferencia de Buffer o Hootsuite?' },
        answer: { en: 'Antwork is AI-native: you talk to your own AI (Claude, ChatGPT, Cursor) and it ships posts via Antwork. Buffer/Hootsuite are GUIs you switch into. We don\'t replace your AI tool — we extend it to social.', es: 'Antwork es AI-native: hablas con tu IA (Claude, ChatGPT, Cursor) y publica vía Antwork. Buffer/Hootsuite son GUIs a las que tienes que entrar. No reemplazamos tu IA — la extendemos a redes sociales.' },
      },
      {
        question: { en: 'Can I batch a month of content in one go?', es: '¿Puedo lotear un mes de contenido de una vez?' },
        answer: { en: 'Yes — point your AI at a content brief or a backlog of ideas and ask it to schedule the next 30 days. Antwork validates each post against the target platform and queues them at the right times.', es: 'Sí — apunta tu IA a un brief de contenido o un backlog de ideas y pídele que programe los próximos 30 días. Antwork valida cada post contra la plataforma objetivo y los encola en los horarios correctos.' },
      },
    ],
  },

  businesses: {
    eyebrow: { en: 'Antwork for businesses', es: 'Antwork para empresas' },
    useCases: [
      {
        tag: { en: 'Multi-channel announcement', es: 'Anuncio multicanal' },
        prompt: { en: '"Announce the new pricing on LinkedIn, X, Facebook, and our company blog — adapt the tone for each."', es: '"Anuncia el nuevo pricing en LinkedIn, X, Facebook y el blog corporativo — adapta el tono a cada uno."' },
        outcome: { en: 'Four platform-native versions of the same announcement, scheduled together so the message lands consistently across channels.', es: 'Cuatro versiones nativas del mismo anuncio, programadas juntas para que el mensaje aterrice de forma consistente en todos los canales.' },
      },
      {
        tag: { en: 'Recurring update', es: 'Actualización recurrente' },
        prompt: { en: '"Schedule a weekly company update on LinkedIn every Monday at 9am — pull last week\'s shipped features from this Linear export."', es: '"Programa una actualización semanal en LinkedIn cada lunes a las 9 — saca las features lanzadas la semana pasada de este export de Linear."' },
        outcome: { en: 'Auto-templated weekly post that ships even if your marketing person is on vacation. Source data updates the post each Monday.', es: 'Post semanal templado automáticamente que sale aunque tu responsable de marketing esté de vacaciones. Los datos de origen actualizan el post cada lunes.' },
      },
      {
        tag: { en: 'Crisis response', es: 'Respuesta de crisis' },
        prompt: { en: '"Draft a measured response to this customer complaint thread — formal but human, mention the fix is shipping Tuesday."', es: '"Redacta una respuesta medida a este hilo de queja — formal pero humano, menciona que el fix sale el martes."' },
        outcome: { en: 'A drafted reply ready for your review with the right tone, no defensiveness, no AI tells. Publish only after a human looks at it.', es: 'Una respuesta lista para tu revisión con el tono correcto, sin actitud defensiva, sin tells de IA. Solo se publica después de que un humano la revise.' },
      },
    ],
    faqs: [
      {
        question: { en: 'Does Antwork support multiple team members posting to the same accounts?', es: '¿Soporta Antwork varios miembros de equipo publicando a las mismas cuentas?' },
        answer: { en: 'Yes — invite teammates to a workspace with role-based permissions (admin, editor, reviewer). Everyone uses the same OAuth-connected accounts; there\'s an audit log for who shipped what.', es: 'Sí — invita a tus compañeros al workspace con permisos por rol (admin, editor, revisor). Todos usan las mismas cuentas conectadas vía OAuth; hay un log de auditoría de quién publicó qué.' },
      },
      {
        question: { en: 'How do you ensure brand safety and compliance?', es: '¿Cómo se asegura el cumplimiento de marca y normativo?' },
        answer: { en: 'Brand DNA includes a banned-words list and tone constraints; the AI checks every draft against them. Approval workflows keep a human in the loop for sensitive accounts. All actions are logged.', es: 'El ADN de marca incluye lista de palabras prohibidas y restricciones de tono; la IA revisa cada borrador. Los flujos de aprobación mantienen a un humano en el ciclo para cuentas sensibles. Todas las acciones quedan registradas.' },
      },
      {
        question: { en: 'What analytics do you provide for executive reports?', es: '¿Qué analítica ofrecéis para reportes ejecutivos?' },
        answer: { en: 'Per-platform impressions, engagement, clicks, and follower growth. Export-ready summaries by week, month, or campaign. Your AI can pull this and write the executive narrative on top.', es: 'Impresiones, engagement, clics y crecimiento de seguidores por plataforma. Resúmenes exportables por semana, mes o campaña. Tu IA puede sacar los datos y escribir la narrativa ejecutiva encima.' },
      },
      {
        question: { en: 'Can my AI tool talk to Antwork without me leaving Slack/Teams?', es: '¿Puede mi IA hablar con Antwork sin que salga de Slack/Teams?' },
        answer: { en: 'If your team uses an AI assistant inside Slack/Teams that supports MCP, Antwork plugs in there too. Same prompt, same workspace, the assistant ships the post.', es: 'Si tu equipo usa un asistente de IA en Slack/Teams compatible con MCP, Antwork se conecta también ahí. Mismo prompt, mismo workspace, el asistente publica el post.' },
      },
    ],
  },

  'content-creators': {
    eyebrow: { en: 'Antwork for content creators', es: 'Antwork para creadores' },
    useCases: [
      {
        tag: { en: 'Repurpose', es: 'Repurpose' },
        prompt: { en: '"Take my latest 10-minute YouTube video and turn it into 5 X tweets, 1 LinkedIn carousel, and 3 IG captions — keep my voice."', es: '"Coge mi último vídeo de YouTube de 10 minutos y conviértelo en 5 tweets de X, 1 carrusel de LinkedIn y 3 captions de IG — mantén mi voz."' },
        outcome: { en: 'Nine pieces of cross-platform content drafted from one video, each platform-native, all queued for review. One video → a week of posts.', es: 'Nueve piezas de contenido cross-platform desde un solo vídeo, todas nativas por red y encoladas para revisión. Un vídeo → una semana de posts.' },
      },
      {
        tag: { en: 'Drop coordination', es: 'Coordinación de drop' },
        prompt: { en: '"My new podcast episode drops Thursday — schedule a teaser on Threads Wednesday night, the announcement on X Thursday at 7am, IG Reel Thursday noon."', es: '"Mi nuevo episodio de podcast sale el jueves — programa un teaser en Threads el miércoles por la noche, el anuncio en X el jueves a las 7, un Reel de IG el jueves a mediodía."' },
        outcome: { en: 'Three coordinated posts pre-scheduled to the minute, each format-correct, each landing right when your audience is awake.', es: 'Tres posts coordinados pre-programados al minuto, cada uno con su formato y su franja horaria de máximo alcance.' },
      },
      {
        tag: { en: 'Q&A push', es: 'Q&A push' },
        prompt: { en: '"Schedule a Q&A post on Threads tomorrow at 6pm — give me 3 hook variants to choose from."', es: '"Programa un Q&A en Threads mañana a las 18:00 — dame 3 variantes de gancho para elegir."' },
        outcome: { en: 'Three hook drafts surfaced for you to pick; the chosen one queues for 6pm. Replies route back to your AI for triage.', es: 'Tres ganchos para que elijas; el seleccionado se encola para las 18:00. Las respuestas vuelven a tu IA para triaje.' },
      },
    ],
    faqs: [
      {
        question: { en: 'How does Antwork learn my creator voice?', es: '¿Cómo aprende Antwork mi voz como creador?' },
        answer: { en: 'When you connect your accounts, Antwork analyzes your top-performing posts and builds a Voice Profile per platform — your hooks, your sentence length, your in-jokes. Drafts use that profile so they sound like you.', es: 'Al conectar tus cuentas, Antwork analiza tus posts con mejor rendimiento y construye un perfil de voz por plataforma — tus ganchos, longitud de frase, expresiones internas. Los borradores usan ese perfil para sonar a ti.' },
      },
      {
        question: { en: 'Does it work for niche audiences (gaming, fitness, beauty)?', es: '¿Funciona para audiencias de nicho (gaming, fitness, beauty)?' },
        answer: { en: 'Yes. The Voice Profile picks up niche vocabulary and references from your existing posts. The more you publish, the more on-niche the AI gets.', es: 'Sí. El perfil de voz capta el vocabulario y las referencias del nicho desde tus posts existentes. Cuanto más publicas, más on-niche se vuelve la IA.' },
      },
      {
        question: { en: 'Can I batch a month\'s worth of content?', es: '¿Puedo lotear un mes de contenido?' },
        answer: { en: 'Yes — point your AI at a content backlog or a pillar topic and ask for the next 30 days across your platforms. Antwork validates each post against the target platform and queues them.', es: 'Sí — apunta tu IA a un backlog o un pilar temático y pide los próximos 30 días en todas tus plataformas. Antwork valida cada post y los encola.' },
      },
      {
        question: { en: 'Will my followers feel posts are AI-generated?', es: '¿Notarán mis seguidores que los posts son de IA?' },
        answer: { en: 'Only if you let them. The Voice Profile + your prompts decide. We bias hard toward your real voice; AI tells (em-dash overload, "delve", filler) get filtered out unless you allow them.', es: 'Solo si lo permites. El perfil de voz + tus prompts deciden. Sesgamos fuerte hacia tu voz real; los tells de IA (rayas em, "delve", relleno) se filtran salvo que los permitas.' },
      },
    ],
  },

  'community-managers': {
    eyebrow: { en: 'Antwork for community managers', es: 'Antwork para community managers' },
    useCases: [
      {
        tag: { en: 'Weekly cadence', es: 'Cadencia semanal' },
        prompt: { en: '"Schedule the next 7 days of community posts across our 4 platforms — pull from this content brief, vary the format."', es: '"Programa los próximos 7 días de posts en nuestras 4 plataformas — usa este brief, varía el formato."' },
        outcome: { en: '28 platform-native posts scheduled for the week — text on X, carousels on IG, long-form on LinkedIn, polls on YouTube.', es: '28 posts nativos por plataforma programados para la semana — texto en X, carruseles en IG, formato largo en LinkedIn, encuestas en YouTube.' },
      },
      {
        tag: { en: 'Reply triage', es: 'Triaje de respuestas' },
        prompt: { en: '"Draft replies to the 12 unanswered comments on yesterday\'s LinkedIn post — match our community voice, no corporate stiff."', es: '"Redacta respuestas a los 12 comentarios sin contestar del post de LinkedIn de ayer — voz de comunidad, nada corporativo."' },
        outcome: { en: 'Twelve drafted replies queued for review. Approve in bulk; the ones that need a personal touch get flagged.', es: 'Doce respuestas redactadas y encoladas para revisión. Aprueba en lote; las que necesitan toque personal se señalan.' },
      },
      {
        tag: { en: 'Event recap', es: 'Recap de evento' },
        prompt: { en: '"Write a recap of yesterday\'s AMA — long-form for LinkedIn, thread for X, casual for our Discord channel."', es: '"Escribe un recap del AMA de ayer — formato largo para LinkedIn, hilo para X, casual para el canal de Discord."' },
        outcome: { en: 'Three recaps in three formats from the same event. Same facts, three voices — community-correct on each.', es: 'Tres recaps en tres formatos desde el mismo evento. Mismos hechos, tres voces — community-correct en cada plataforma.' },
      },
    ],
    faqs: [
      {
        question: { en: 'How does Antwork keep our community\'s tone (slang, inside jokes)?', es: '¿Cómo mantiene Antwork el tono de la comunidad (slang, expresiones internas)?' },
        answer: { en: 'Your Voice Profile per platform learns from your existing posts and replies — including the inside jokes and slang. You can also pin reference posts the AI must mimic.', es: 'El perfil de voz por plataforma aprende de tus posts y respuestas — incluyendo expresiones internas y slang. También puedes fijar posts de referencia que la IA debe imitar.' },
      },
      {
        question: { en: 'Can I monitor mentions and replies across platforms in one place?', es: '¿Puedo monitorizar menciones y respuestas de varias plataformas en un solo sitio?' },
        answer: { en: 'Mentions and replies on connected accounts surface in your AI tool via Antwork. Ask "what comments need a reply?" and the AI returns the queue.', es: 'Las menciones y respuestas de las cuentas conectadas aparecen en tu IA vía Antwork. Pregunta "¿qué comentarios necesitan respuesta?" y la IA te devuelve la cola.' },
      },
      {
        question: { en: 'Does Antwork integrate with Discord or Slack?', es: '¿Se integra Antwork con Discord o Slack?' },
        answer: { en: 'Discord and Slack are not on the publishing roadmap directly, but you can hand off content to AI assistants in those platforms via MCP. Antwork drafts; your bot ships to the channel.', es: 'Discord y Slack no están en la hoja de ruta de publicación directa, pero puedes pasar contenido a asistentes de IA en esas plataformas vía MCP. Antwork redacta; tu bot publica en el canal.' },
      },
      {
        question: { en: 'Can I set posting cadence rules per platform?', es: '¿Puedo definir reglas de cadencia por plataforma?' },
        answer: { en: 'Yes — set per-platform default times and frequency in Brand DNA (e.g. LinkedIn 1×/day at 9am, X 4×/day, IG 3×/week). The AI respects them when scheduling.', es: 'Sí — define horarios y frecuencia por plataforma en el ADN de marca (p. ej. LinkedIn 1×/día a las 9, X 4×/día, IG 3×/semana). La IA los respeta al programar.' },
      },
    ],
  },
}

export function getAudienceContent(slug: string): AudienceContent | undefined {
  return data[slug]
}
