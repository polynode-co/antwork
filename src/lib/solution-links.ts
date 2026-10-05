/**
 * Solution pages -> sibling solutions and the feature pages each is about (#590).
 *
 * Import-free on purpose: the solution pages are client components, and this
 * is all they need. Every href is asserted against the route tree and the
 * redirect list in `test/unit/cross-links.test.ts`.
 */

export const SOLUTION_SLUGS = ['agencies', 'businesses', 'content-creators'] as const;
export type SolutionSlug = (typeof SOLUTION_SLUGS)[number];

export type FeatureSlug =
  | 'ai-content'
  | 'analytics'
  | 'mcp-apps'
  | 'scheduling'
  | 'voice-profiles'
  | 'workspaces';

/**
 * The features each solution page is actually about. Each one is the subject
 * of a section on that page, not a general "you might also like".
 */
export const SOLUTION_FEATURES: Record<SolutionSlug, FeatureSlug[]> = {
  agencies: ['workspaces', 'voice-profiles', 'analytics'],
  businesses: ['scheduling', 'ai-content', 'voice-profiles'],
  'content-creators': ['voice-profiles', 'ai-content', 'scheduling'],
};

export function solutionSiblings(current: SolutionSlug): SolutionSlug[] {
  return SOLUTION_SLUGS.filter((s) => s !== current);
}
