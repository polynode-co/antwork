/**
 * The one `LinkedIn-Version` header every versioned (`/rest`) call sends.
 *
 * It was a literal `'202601'` in sixteen places across eight files, so a bump
 * was a hunt and a missed copy kept running on a version until it sunset and
 * started failing. LinkedIn supports each version for at least a year and
 * rejects a request whose version has sunset (202511 sunsets 2026-11-16).
 *
 * 202610 is the newest version as of 2026-10-20 and serves every endpoint
 * here: no change between 202602 and 202610 touches posts, documents, the
 * share statistics or organization ACLs, and the one breaking change on
 * memberCreatorPostAnalytics (202605, `metricType` becomes a plain string) is
 * a field nothing reads. It is also at least 202604, which the
 * POST_SAVE / LINK_CLICKS / FOLLOWER_GAINED_FROM_CONTENT /
 * PROFILE_VIEW_FROM_CONTENT query types in `metrics.ts` need.
 * https://learn.microsoft.com/en-us/linkedin/marketing/versioning
 * https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes
 *
 * `networkSizes` (followers.ts) is not in that review; it is a long-standing
 * community-management endpoint with no version-specific notes.
 *
 * The unversioned `/v2/*` paths (assets, ugcPosts, me, organizationAcls)
 * ignore it.
 */
export const LINKEDIN_API_VERSION = '202610';
