/** The free tools under `/tools/<slug>`. */
export type ToolSlug =
  | 'best-time-to-post'
  | 'linkedin-text-formatter'
  | 'post-ideas'
  | 'hashtag-generator'
  | 'instagram-grid-planner'
  | 'thread-maker'
  | 'engagement-calculator'
  | 'character-counter'
  | 'font-generator'
  | 'image-size-guide';

/**
 * The three tools each tool's page links to in its "More free tools" block,
 * picked by the job that comes next, not by list order (#3509). Taking the
 * first three of one list gave best-time, the LinkedIn formatter and post ideas
 * almost every related link and left the font generator with one internal link
 * (the `/tools` hub).
 *
 * The platform leaves render the same block as their hub, so a row counts once
 * per page: best-time 9 pages, image-size 8, engagement 4, character-counter 3,
 * every other tool 1. `test/unit/related-tools.test.ts` holds every tool to at
 * least one inbound page and the font generator to at least nine (16 here).
 */
export const RELATED: Record<ToolSlug, readonly [ToolSlug, ToolSlug, ToolSlug]> = {
  'best-time-to-post': ['engagement-calculator', 'post-ideas', 'linkedin-text-formatter'],
  'linkedin-text-formatter': ['font-generator', 'character-counter', 'post-ideas'],
  'post-ideas': ['hashtag-generator', 'font-generator', 'best-time-to-post'],
  'hashtag-generator': ['post-ideas', 'font-generator', 'best-time-to-post'],
  'instagram-grid-planner': ['image-size-guide', 'font-generator', 'hashtag-generator'],
  'thread-maker': ['character-counter', 'font-generator', 'post-ideas'],
  'engagement-calculator': ['best-time-to-post', 'post-ideas', 'hashtag-generator'],
  'character-counter': ['font-generator', 'thread-maker', 'linkedin-text-formatter'],
  'font-generator': ['linkedin-text-formatter', 'character-counter', 'hashtag-generator'],
  'image-size-guide': ['instagram-grid-planner', 'font-generator', 'best-time-to-post'],
};
