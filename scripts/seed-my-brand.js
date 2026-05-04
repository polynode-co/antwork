/**
 * Seed the existing "My brand" workspace in dev (antwork-app-dev-01) for
 * tester-1@example.com with realistic, fully-populated demo data.
 *
 * Additive only — does NOT delete existing posts or overwrite the workspace
 * doc (it merges settings). Run with --execute to write; default is dry run.
 *
 *   node scripts/seed-my-brand.js              # dry run
 *   node scripts/seed-my-brand.js --execute    # apply
 */

const admin = require('firebase-admin');
const crypto = require('crypto');

const PROJECT_ID = 'antwork-app-dev-01';
const UID = 'RedactedUid08000000000000000';
const WS_ID = 'RedactedWorkspace01';
const EXECUTE = process.argv.includes('--execute');

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: PROJECT_ID,
});
const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;

const now = new Date();
const days = (n) => new Date(now.getTime() + n * 24 * 60 * 60 * 1000);

const newId = () => db.collection('_').doc().id; // Firestore auto-id generator

// Stable IDs for social accounts so we can reference them in posts/settings.
const SA = {
  linkedin: `sa_${crypto.randomBytes(8).toString('hex')}`,
  x: `sa_${crypto.randomBytes(8).toString('hex')}`,
  instagram: `sa_${crypto.randomBytes(8).toString('hex')}`,
  threads: `sa_${crypto.randomBytes(8).toString('hex')}`,
};

// ---------- brand_dna ----------
const brandDna = {
  workspaceId: WS_ID,
  brandIdentity: {
    website: 'https://antwork.io',
    brandName: 'Antwork',
    branding: {
      colors: {
        primary: '#FF6B2C',
        secondary: '#0A0A0A',
        accent: '#F5F0E8',
        background: '#0A0A0A',
        textPrimary: '#F5F0E8',
        textSecondary: '#A8A29E',
      },
      fonts: [{ family: 'Inter' }, { family: 'JetBrains Mono' }],
      typography: {
        fontFamilies: {
          primary: 'Inter',
          heading: 'Inter',
          code: 'JetBrains Mono',
        },
      },
    },
  },
  contentGuidelines: {
    keyMessages:
      'AI-native social media. Stop tab-switching to publish — let your AI assistant draft, review and post for you.',
    contentThemes:
      'AI workflows, founder build-in-public, MCP/agent ecosystem, social-media automation, creator productivity.',
    additionalGuidance: {
      en:
        'Always speak as a solo founder (I/my). Avoid the literal token "MCP" in marketing-style copy — say "from your AI assistant" instead. Cite real numbers when possible.',
      es:
        'Habla siempre como fundador en solitario (yo/mi). Evita el término literal "MCP" en copy de marketing — di "desde tu asistente de IA". Cita números reales cuando sea posible.',
    },
    mainGoals: {
      en: [
        'Educate founders on AI-native posting workflows',
        'Drive trial signups from build-in-public threads',
        'Build trust through transparent product updates',
      ],
      es: [
        'Enseñar a los fundadores flujos de publicación con IA',
        'Conseguir altas de prueba desde hilos de build-in-public',
        'Generar confianza con actualizaciones transparentes del producto',
      ],
    },
    toneOfVoice: {
      en: ['Direct', 'Confident', 'Builder-first', 'Lightly contrarian'],
      es: ['Directo', 'Seguro', 'Pensado por builders', 'Ligeramente contrario al consenso'],
    },
    targetAudience: {
      en: [
        'Solo founders shipping in public',
        'Indie hackers who already use Claude / ChatGPT daily',
        'Small marketing teams burnt out on schedulers',
      ],
      es: [
        'Fundadores en solitario que publican en abierto',
        'Indie hackers que ya usan Claude / ChatGPT a diario',
        'Equipos de marketing pequeños cansados de los schedulers',
      ],
    },
    formats: ['Image', 'Carousel', 'Short video', 'Text-only'],
    length: 'Medium',
    postingFrequency: 'Daily',
    includeHashtags: 'sometimes',
    includeEmojis: 'sometimes',
    contentPurpose: ['Educate', 'Inspire', 'Promote'],
    postStructure: ['Hook', 'Body', 'CTA'],
    optimizeByPlatform: true,
    language: 'en',
  },
  extractionStatus: 'completed',
  extractionAttempt: 1,
  extractionStartedAt: days(-30),
  extractionCompletedAt: days(-30),
  createdAt: days(-30),
  updatedAt: days(-1),
};

// ---------- social_accounts ----------
const voiceLinkedIn = {
  toneDescriptors: { en: ['Direct', 'Pragmatic', 'Confident'], es: ['Directo', 'Pragmático', 'Seguro'] },
  writingStyle: {
    en: 'Short paragraphs, one idea per line, occasional em-dashes. Opens with a hook in the first line.',
    es: 'Párrafos cortos, una idea por línea, guiones ocasionales. Abre con un gancho en la primera línea.',
  },
  vocabularyLevel: { en: 'Founder-technical (B2B SaaS, AI, MCP terminology)', es: 'Técnico de fundador (SaaS B2B, IA, terminología MCP)' },
  sentenceStructure: { en: 'Short, punchy. Mixes statements with rhetorical questions.', es: 'Cortas y directas. Mezcla afirmaciones con preguntas retóricas.' },
  emojiUsage: { en: 'Rare — at most one per post for emphasis', es: 'Escaso — como mucho uno por post para enfatizar' },
  hashtagStyle: { en: 'Minimal, 1-2 niche hashtags at end', es: 'Mínimo, 1-2 hashtags de nicho al final' },
  ctaPatterns: { en: 'Soft CTAs: "DM me", "what would you build?"', es: 'CTAs suaves: "escríbeme", "¿qué construirías?"' },
  contentThemes: { en: ['Build-in-public', 'AI tooling', 'MCP'], es: ['Build-in-public', 'Herramientas de IA', 'MCP'] },
  examplePhrases: {
    en: ['Shipped this in a weekend.', "Here's what I learned —", 'Counterintuitive take:'],
    es: ['Lo hice en un finde.', 'Esto es lo que aprendí —', 'Opinión a contracorriente:'],
  },
  uniqueMannerisms: { en: 'Often opens with a contrarian one-liner.', es: 'Suele abrir con una frase contracorriente.' },
};

const voiceX = {
  toneDescriptors: { en: ['Punchy', 'Witty', 'Casual'], es: ['Directo', 'Ingenioso', 'Casual'] },
  writingStyle: { en: 'One-line hot takes, occasional threads.', es: 'Frases sueltas y opiniones, hilos ocasionales.' },
  vocabularyLevel: { en: 'Indie-hacker casual', es: 'Casual de indie hacker' },
  sentenceStructure: { en: 'Single sentences. Lowercase common.', es: 'Frases sueltas. Minúsculas habituales.' },
  emojiUsage: { en: 'Occasional, never as a substitute for a word', es: 'Ocasional, nunca como sustituto de palabras' },
  hashtagStyle: { en: 'Almost never', es: 'Casi nunca' },
  ctaPatterns: { en: 'Replies > follows. "reply if you want it"', es: 'Respuestas > follows. "responde si lo quieres"' },
  contentThemes: { en: ['MRR updates', 'Hot takes', 'Tooling'], es: ['Updates de MRR', 'Opiniones', 'Herramientas'] },
  examplePhrases: { en: ['hot take:', 'unpopular opinion —', 'shipped:'], es: ['opinión caliente:', 'opinión impopular —', 'enviado:'] },
  uniqueMannerisms: { en: 'lowercase first letter; em-dash before punchline', es: 'primera letra en minúscula; guion largo antes del remate' },
};

const socialAccounts = [
  {
    id: SA.linkedin,
    workspaceId: WS_ID,
    ownerId: UID,
    platform: 'linkedin',
    accountId: 'urn:li:person:demo-iker',
    accountName: 'Iker González',
    accountHandle: 'iker-gonzalez',
    accountType: 'personal',
    profileImageUrl:
      'https://lh3.googleusercontent.com/a/example-avatar=s96-c',
    isActive: true,
    connectedAt: days(-25),
    lastSyncAt: days(-1),
    tokenHealthStatus: 'needs_reconnection',
    lastHealthCheckAt: days(-1),
    voiceProfileStatus: 'completed',
    voicePostCount: 47,
    voiceAnalysis: voiceLinkedIn,
    lastVoiceSyncAt: days(-2),
  },
  {
    id: SA.x,
    workspaceId: WS_ID,
    ownerId: UID,
    platform: 'x',
    accountId: '1234567890',
    accountName: 'Iker',
    accountHandle: 'iker',
    accountType: 'personal',
    isActive: true,
    connectedAt: days(-25),
    lastSyncAt: days(-1),
    tokenHealthStatus: 'needs_reconnection',
    lastHealthCheckAt: days(-1),
    voiceProfileStatus: 'completed',
    voicePostCount: 218,
    voiceAnalysis: voiceX,
    lastVoiceSyncAt: days(-2),
  },
  {
    id: SA.instagram,
    workspaceId: WS_ID,
    ownerId: UID,
    platform: 'instagram',
    accountId: '17841400000000000',
    accountName: 'Antwork',
    accountHandle: 'antwork.io',
    accountType: 'organization',
    isActive: true,
    connectedAt: days(-20),
    tokenHealthStatus: 'needs_reconnection',
    voiceProfileStatus: 'pending',
    loginType: 'instagram_business_login',
  },
  {
    id: SA.threads,
    workspaceId: WS_ID,
    ownerId: UID,
    platform: 'threads',
    accountId: 'th_demo_001',
    accountName: 'Iker',
    accountHandle: 'iker',
    accountType: 'personal',
    isActive: true,
    connectedAt: days(-15),
    tokenHealthStatus: 'needs_reconnection',
    voiceProfileStatus: 'pending',
  },
];

// ---------- workspace settings merge ----------
const workspaceSettingsMerge = {
  settings: {
    allowMemberInvites: false,
    socialMediaConnections: {
      linkedin: true,
      x: true,
      instagram: true,
      threads: true,
    },
    selectedSocialAccounts: {
      linkedin: [SA.linkedin],
      x: [SA.x],
      instagram: [SA.instagram],
      threads: [SA.threads],
    },
    defaultPostingSchedule: {
      timezone: 'Europe/Madrid',
      preferredTimes: ['09:00', '13:00', '18:00'],
    },
  },
  updatedAt: now,
};

// ---------- posts ----------
const baseHashtags = ['buildinpublic', 'aiautomation', 'indiehackers'];

const drafts = [
  {
    text:
      "Counterintuitive take: most schedulers solve a problem founders don't actually have.\n\nThe real friction isn't \"when to post\" — it's \"do I have to leave my AI tab to post this?\"",
    platforms: ['linkedin', 'x'],
    goal: 'Educate',
    voice: 'Bold / opinionated',
    theme: 'Anti-scheduler',
  },
  {
    text:
      "I shipped a feature today entirely by talking to my AI assistant.\n\nNo dashboard. No drag-drop. Just: \"draft a thread on this, queue for tomorrow, optimize for X.\"\n\nIt felt like the future.",
    platforms: ['linkedin'],
    goal: 'Inspire',
    voice: 'Casual',
    theme: 'AI-native workflows',
  },
  {
    text: "hot take — the next billion-dollar SaaS won't have a UI you log into.",
    platforms: ['x'],
    goal: 'Start a conversation',
    voice: 'Bold / opinionated',
    theme: 'Future of SaaS',
  },
];

const scheduled = [
  {
    text:
      "How I went from 4 hours/week of social media admin to ~15 minutes:\n\n1. Connected my socials once.\n2. Told my AI my brand voice in plain English.\n3. Now I just say \"post this\" — review, ship, done.\n\nThe whole stack is below 👇",
    platforms: ['linkedin'],
    scheduledFor: days(1),
    goal: 'Educate',
    voice: 'Casual',
    theme: 'Workflow breakdown',
  },
  {
    text:
      "shipped: per-platform tone optimization.\n\nlinkedin gets the long-form. x gets the punchline. same source post, no copy-paste.",
    platforms: ['x', 'linkedin'],
    scheduledFor: days(2),
    optimizePerPlatform: true,
    platformTexts: {
      x: 'shipped: per-platform tone optimization. linkedin gets the long-form, x gets the punchline.',
      linkedin:
        'New today: per-platform tone optimization.\n\nWrite the post once. The AI rewrites it for each platform — keeping the long-form context for LinkedIn, distilling to a single line for X.\n\nNo more copy-paste tax.',
    },
    goal: 'Promote',
    voice: 'Confident',
    theme: 'Product update',
  },
  {
    text: 'Carousel: 5 things I wish I knew before building an AI-native SaaS.',
    platforms: ['instagram'],
    scheduledFor: days(3),
    goal: 'Educate',
    voice: 'Expert',
    theme: 'Lessons learned',
  },
];

const published = [
  {
    text:
      "I rewrote my entire posting workflow around one idea: the AI is the UI.\n\n2 weeks in, I've posted 23 things across 4 platforms. Total time spent in a scheduler: 0 minutes.",
    platforms: ['linkedin', 'x'],
    publishedAt: days(-2),
    metrics: {
      linkedin: { likes: 142, comments: 38, shares: 11, impressions: 8420, clicks: 96 },
      x: { likes: 89, comments: 14, shares: 7, impressions: 5210, bookmarks: 22 },
    },
    goal: 'Inspire',
    voice: 'Confident',
    theme: 'AI-native workflows',
  },
  {
    text:
      "build update — voice profiles now run automatically when you connect an account.\n\npulls your last 50 posts. extracts tone, vocabulary, mannerisms. the AI writes in *your* voice from day one.",
    platforms: ['x', 'linkedin'],
    publishedAt: days(-5),
    metrics: {
      x: { likes: 54, comments: 9, shares: 4, impressions: 3120, bookmarks: 18 },
      linkedin: { likes: 71, comments: 12, shares: 3, impressions: 4015, clicks: 41 },
    },
    goal: 'Promote',
    voice: 'Casual',
    theme: 'Product update',
  },
  {
    text:
      "Unpopular opinion: the \"content calendar\" is the wrong abstraction.\n\nNobody who actually grows on social media plans 30 days in advance. They react. They riff. They ship the moment something clicks.\n\nThe tools we use should look like that.",
    platforms: ['linkedin'],
    publishedAt: days(-9),
    metrics: {
      linkedin: { likes: 312, comments: 87, shares: 26, impressions: 14200, clicks: 178 },
    },
    goal: 'Start a conversation',
    voice: 'Bold / opinionated',
    theme: 'Anti-scheduler',
  },
  {
    text: 'shipped: post deletion now cascades across LinkedIn + X. one click, gone everywhere.',
    platforms: ['x'],
    publishedAt: days(-12),
    metrics: {
      x: { likes: 41, comments: 6, shares: 2, impressions: 1980, bookmarks: 7 },
    },
    goal: 'Promote',
    voice: 'Casual',
    theme: 'Product update',
  },
];

const failed = [
  {
    text: 'reel: the 30-second tour of the new compose flow.',
    platforms: ['instagram'],
    publishedAt: days(-1),
    failure: {
      instagram: {
        status: 'failed',
        statusCode: 401,
        errorMessage: 'Instagram access token expired',
        actionableAdvice: 'Reconnect your Instagram account in Settings → Socials.',
      },
    },
    goal: 'Promote',
    voice: 'Casual',
    theme: 'Product update',
  },
];

function buildPost(p, status) {
  const id = newId();
  const platformsForAccountIds = (platforms) => {
    const out = {};
    for (const pl of platforms) if (SA[pl]) out[SA[pl]] = {};
    return out;
  };
  const doc = {
    id,
    workspaceId: WS_ID,
    ownerId: UID,
    createdBy: UID,
    updatedBy: UID,
    content: {
      text: p.text,
      hashtags: baseHashtags.slice(0, 2),
      mentions: [],
      mediaUrls: [],
    },
    platforms: p.platforms,
    status,
    createdAt: now,
    updatedAt: now,
    goal: p.goal,
    voice: p.voice,
    theme: p.theme,
    postFocus: '',
    primaryPurpose: p.goal,
    postStructure: 'Hook → Value → CTA',
  };
  if (p.optimizePerPlatform) {
    doc.optimizePerPlatform = true;
    doc.platformTexts = p.platformTexts;
  }
  if (status === 'scheduled') {
    doc.scheduledFor = p.scheduledFor;
  }
  if (status === 'published') {
    doc.publishedAt = p.publishedAt;
    doc.scheduledFor = p.publishedAt;
    doc.platformStatus = {};
    doc.platformMetrics = {};
    for (const pl of p.platforms) {
      const m = p.metrics?.[pl];
      doc.platformStatus[pl] = {
        status: 'success',
        postId: `${pl}_${crypto.randomBytes(6).toString('hex')}`,
        publishedUrl: `https://${pl}.example/${crypto.randomBytes(4).toString('hex')}`,
      };
      if (m) {
        doc.platformMetrics[pl] = {
          metrics: m,
          fetchedAt: now,
          platformPostId: doc.platformStatus[pl].postId,
        };
      }
    }
    doc.metricsUpdatedAt = now;
    doc.platformMetadata = platformsForAccountIds(p.platforms);
  }
  if (status === 'failed') {
    doc.scheduledFor = p.publishedAt;
    doc.platformStatus = p.failure;
    doc.errorMessage = Object.values(p.failure)[0]?.errorMessage;
  }
  return doc;
}

const allPosts = [
  ...drafts.map((p) => buildPost(p, 'draft')),
  ...scheduled.map((p) => buildPost(p, 'scheduled')),
  ...published.map((p) => buildPost(p, 'published')),
  ...failed.map((p) => buildPost(p, 'failed')),
];

// ---------- workspace_topics ----------
const topics = [
  {
    id: newId(),
    workspaceId: WS_ID,
    title: 'Why AI agents will replace social media schedulers',
    description:
      "A POV piece on why static schedulers can't keep up with reactive, AI-driven posting workflows.",
    contentType: 'thought-leadership',
    suggestedPlatforms: ['linkedin', 'x'],
    suggestedGoal: 'Start a conversation',
    suggestedVoice: 'Bold / opinionated',
    tags: ['ai', 'antischedule', 'pov'],
    status: 'idea',
    source: 'ai-brainstorm',
    createdBy: UID,
    createdAt: days(-3),
    updatedAt: days(-3),
  },
  {
    id: newId(),
    workspaceId: WS_ID,
    title: 'Behind the scenes: the MCP server powering Antwork',
    description: "How Antwork's MCP server lets Claude/ChatGPT publish on a user's behalf.",
    contentType: 'build-in-public',
    suggestedPlatforms: ['linkedin', 'x', 'threads'],
    suggestedGoal: 'Educate',
    suggestedVoice: 'Expert',
    tags: ['mcp', 'engineering', 'bts'],
    status: 'ready',
    source: 'manual',
    createdBy: UID,
    createdAt: days(-6),
    updatedAt: days(-1),
  },
  {
    id: newId(),
    workspaceId: WS_ID,
    title: 'My 4-hours-to-15-minutes social workflow',
    description: 'Personal story of compressing the weekly social grind using AI agents.',
    contentType: 'personal-story',
    suggestedPlatforms: ['linkedin'],
    suggestedGoal: 'Inspire',
    suggestedVoice: 'Casual',
    tags: ['workflow', 'productivity'],
    status: 'used',
    source: 'manual',
    createdBy: UID,
    createdAt: days(-14),
    updatedAt: days(-2),
  },
];

// ---------- agent_conversations ----------
const agentConversation = {
  id: newId(),
  workspaceId: WS_ID,
  userId: UID,
  title: 'LinkedIn post about per-platform tone optimization',
  agentSessionId: `sess_${crypto.randomBytes(10).toString('hex')}`,
  createdAt: days(-1),
  updatedAt: days(-1),
  messages: [
    {
      role: 'user',
      content:
        "Draft a LinkedIn post announcing per-platform tone optimization. Keep it founder-direct.",
    },
    {
      role: 'assistant',
      content:
        "Here's a draft — leading with the why, then the what, then a soft CTA.",
      draftPost: {
        text:
          "I just shipped per-platform tone optimization in Antwork.\n\nWrite the post once — the AI rewrites it for each platform. LinkedIn gets the long-form context. X gets the punchline. Same source, zero copy-paste tax.\n\nIf you've ever pasted the same caption into 4 different boxes... you'll feel this one.",
        platforms: ['linkedin'],
        hashtags: ['buildinpublic', 'aiautomation'],
        goal: 'Promote',
        status: 'saved',
        action: 'draft',
        savedPostId: allPosts[0]?.id,
        savedAction: 'draft',
      },
    },
    {
      role: 'user',
      content: "Tighten it. Cut the last line.",
    },
    {
      role: 'assistant',
      content: 'Tightened — removed the closing rhetorical and saved as a draft.',
      draftPost: {
        text:
          "I just shipped per-platform tone optimization in Antwork.\n\nWrite the post once — the AI rewrites it for each platform. LinkedIn gets the long-form context. X gets the punchline. Same source, zero copy-paste tax.",
        platforms: ['linkedin'],
        hashtags: ['buildinpublic'],
        goal: 'Promote',
        status: 'saved',
        action: 'draft',
        savedPostId: allPosts[0]?.id,
        savedAction: 'draft',
      },
    },
  ],
};

// ---------- ai_chat_history (1:1 with a published post) ----------
const seedChatPostId = allPosts.find((p) => p.status === 'published')?.id;
const aiChat = seedChatPostId
  ? {
      id: newId(),
      workspaceId: WS_ID,
      postId: seedChatPostId,
      userId: UID,
      createdAt: days(-9),
      updatedAt: days(-9),
      messages: [
        {
          role: 'user',
          content: 'Make this more contrarian. The opener is too soft.',
        },
        {
          role: 'assistant',
          content: 'Sharpened the opener — leading with the unpopular-opinion frame.',
          reasoning:
            'Replaced the descriptive opener with a contrarian statement to match the requested edge.',
          status: 'accepted',
          mode: 'text',
        },
      ],
    }
  : null;

// ---------- writer ----------
async function run() {
  console.log(`Project: ${PROJECT_ID}`);
  console.log(`User:    ${UID}  (tester-1@example.com)`);
  console.log(`Ws:      ${WS_ID}  ("My brand")`);
  console.log(`Mode:    ${EXECUTE ? 'EXECUTE (writing)' : 'DRY RUN'}\n`);

  const summary = {
    'brand_dna/': 1,
    'social_accounts/': socialAccounts.length,
    'workspaces/<settings merge>': 1,
    'posts/ (drafts)': drafts.length,
    'posts/ (scheduled)': scheduled.length,
    'posts/ (published)': published.length,
    'posts/ (failed)': failed.length,
    'workspace_topics/': topics.length,
    'agent_conversations/': 1,
    'ai_chat_history/': aiChat ? 1 : 0,
  };
  console.log('Will write:');
  for (const [k, v] of Object.entries(summary)) console.log(`  ${k.padEnd(34)} ${v}`);

  if (!EXECUTE) {
    console.log('\nDry run complete. Re-run with --execute to apply.');
    return;
  }

  console.log('\nWriting...');
  const batch = db.batch();

  batch.set(db.collection('brand_dna').doc(WS_ID), brandDna, { merge: true });

  for (const sa of socialAccounts) {
    batch.set(db.collection('social_accounts').doc(sa.id), sa);
  }

  batch.set(db.collection('workspaces').doc(WS_ID), workspaceSettingsMerge, { merge: true });

  for (const post of allPosts) {
    batch.set(db.collection('posts').doc(post.id), post);
  }

  for (const t of topics) {
    batch.set(db.collection('workspace_topics').doc(t.id), t);
  }

  batch.set(db.collection('agent_conversations').doc(agentConversation.id), agentConversation);

  if (aiChat) batch.set(db.collection('ai_chat_history').doc(aiChat.id), aiChat);

  await batch.commit();
  console.log('Done.');
}

run()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
