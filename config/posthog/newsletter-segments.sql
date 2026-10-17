-- Who gets which version of the monthly changelog email.
--
-- Read by scripts/newsletter-cohorts.mjs, which fills in the segment placeholder
-- on the last line with one of
-- no_account / no_ai / not_shipped / active and fills a static PostHog cohort
-- from the result. The renderer's copy for each segment is in
-- src/lib/emails/changelog.ts; the segment ids must match SEGMENTS in
-- src/lib/changelog-shared.ts (test/unit/newsletter-cohorts.test.ts checks).
--
-- Built on the Firestore warehouse tables rather than events on purpose:
-- server-side events only exist from 2026-08, so an event-only definition puts
-- everyone who connected an account before then in no_account. The one event
-- read here, "has this user's AI ever talked to us", has no Firestore record
-- that survives (oauth_refresh_tokens keeps live grants only).
--
-- A person is in the FIRST segment whose step is missing. `opted_out` (said
-- they will not use an AI, and have not shipped) is computed so it can be
-- excluded: both prompt segments tell the reader to open Claude.
WITH u AS (
  SELECT a.local_id AS uid, fu.ai_opt_out_at AS opt_out
  FROM firebase.auth_users a
  LEFT JOIN firebase.firestore_users fu ON fu.uid = a.local_id
  WHERE a.email IS NOT NULL AND a.email != ''
    AND lower(a.email) NOT LIKE '%@polynode.co'
    AND lower(a.email) NOT LIKE '%@antwork.io'
    AND lower(a.email) != 'iker.gonzalez@antwork.io'
),
acc AS (
  SELECT owner_id AS uid, count() AS ever_accounts
  FROM firebase.firestore_social_accounts
  WHERE (seed_tag IS NULL OR seed_tag = '')
  GROUP BY owner_id
),
p AS (
  SELECT created_by AS uid, countIf(status IN ('scheduled', 'published')) AS shipped
  FROM firebase.firestore_posts
  WHERE deleted_at IS NULL AND (seed_tag IS NULL OR seed_tag = '')
  GROUP BY created_by
),
ai AS (
  SELECT DISTINCT distinct_id AS uid
  FROM events
  WHERE event IN ('mcp_session_started', 'mcp_tool_invoked', '$mcp_tools_list', '$mcp_tool_call')
    AND timestamp > now() - INTERVAL 400 DAY
),
seg AS (
  SELECT u.uid AS uid,
    multiIf(
      coalesce(acc.ever_accounts, 0) = 0, 'no_account',
      ai.uid = '' AND u.opt_out IS NULL AND coalesce(p.shipped, 0) = 0, 'no_ai',
      u.opt_out IS NOT NULL, 'opted_out',
      coalesce(p.shipped, 0) = 0, 'not_shipped',
      'active'
    ) AS segment
  FROM u
  LEFT JOIN acc ON acc.uid = u.uid
  LEFT JOIN p ON p.uid = u.uid
  LEFT JOIN ai ON ai.uid = u.uid
)
SELECT uid AS distinct_id FROM seg WHERE segment = '{segment}'
