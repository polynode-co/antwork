-- Who gets the monthly "what's new" email: every external user we can email.
--
-- Read by scripts/newsletter-audience.mjs, which fills a static PostHog cohort
-- from it. One audience on purpose: the email informs everyone about the
-- month's featured changes (src/lib/emails/changelog.ts), and getting a user
-- set up is the lifecycle workflows' job. PostHog drops anyone who
-- unsubscribed when it sends.
--
-- Built on firebase.auth_users rather than events: it is every account,
-- including those who signed up before server-side events existed (2026-08).
-- Disabled accounts (held signups, the abusive accounts) are left out.
--
-- Our own personal addresses are not written here: the script appends an
-- `AND lower(email) NOT IN (...)` built from the `internalEmails` access list
-- (ACCESS_LISTS, see src/lib/access-lists.ts), which lives outside the repo.
SELECT local_id AS distinct_id
FROM firebase.auth_users
WHERE email IS NOT NULL AND email != ''
  AND (disabled IS NULL OR disabled = false)
  AND lower(email) NOT LIKE '%@polynode.co'
  AND lower(email) NOT LIKE '%@antwork.io'
