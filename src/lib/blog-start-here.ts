/**
 * "Start here" on /blog: a few guides picked by hand for someone new to
 * running social media from an AI. Per locale, because the Spanish blog is its
 * own set of posts, not a translation. A pick must be a live post: retired
 * ones (content/blog/retired.json) are hidden from listings, and
 * test/unit/blog-start-here.test.ts fails if one slips in.
 */
export const START_HERE: Record<'en' | 'es', string[]> = {
  en: [
    'model-context-protocol-for-social-media-claude-cursor',
    'autonomous-ai-agents-for-social-media-management',
    'how-to-manage-multiple-social-media-accounts-for-business',
  ],
  es: [
    'calendario-de-contenido-para-redes-sociales-con-ia',
    'ia-para-crear-contenido-de-redes-sociales-on-brand-guia',
    'estrategia-linkedin-seo-y-marketing-digital-para-empresas',
  ],
};
