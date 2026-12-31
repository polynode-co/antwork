/**
 * Every PostHog event name the app emits, in one place.
 *
 * Names used to be built inline, and two were built by string
 * interpolation. Both went wrong in production:
 *
 * - `tool-analytics.ts` emitted `` `tool_${action}` `` over actions that were
 *   themselves already named `tool_viewed` / `tool_used`, so prd carries
 *   `tool_tool_viewed` events under a name nobody wrote.
 * - The same helper spread caller-supplied props over its own `action`, so any
 *   call site passing `action` in its details minted a brand-new event name.
 *   prd carries `tool_split_thread` and `tool_platform_selected` as a result —
 *   two events that exist only because of a spread order.
 *
 * A computed event name is a schema you cannot grep for and cannot review.
 * Add names here and reference them; never interpolate one at a call site.
 */
export const EVENTS = {
  // Acquisition
  SIGN_UP: 'sign_up',
  // A signup that arrived on a referral link (`?ref=<uid>`), captured on the
  // REFERRER with `referred_user_id` (`lib/referrals/record-referral.ts`).
  REFERRAL_SIGNUP: 'referral_signup',
  // A referred customer's paid invoice credited 30% to the referrer's Stripe
  // balance, captured on the REFERRER (`lib/referrals/referral-credit.ts`):
  // `referred_user_id`, `amount_minor`, `currency`.
  REFERRAL_CREDITED: 'referral_credited',
  // An account attributed to a partner (#3401, `lib/partners/attribution.ts`),
  // captured on the CUSTOMER with `partner` (the slug) and `source` (`link` or
  // `checkout_code`); also sets the person's `partner`.
  PARTNER_ATTRIBUTED: 'partner_attributed',
  // The cookie question's answer (`lib/cookie-consent.ts`), `choice:
  // 'accepted' | 'rejected'`, `surface: 'banner' | 'app'` (public banner or the
  // in-app card; absent before 2026-11-09, when every answer was the banner).
  // Captured after the switch, so a rejection is still counted (cookieless);
  // the accept rate is this split.
  COOKIE_CONSENT_CHOSEN: 'cookie_consent_chosen',

  // Contact form. Fired by the browser once the send is confirmed, not on
  // submit: an attempt that failed is not a lead. Browser-side deliberately —
  // the sender is anonymous, so the server has no distinct id to attribute
  // this to, while the browser already holds one along with the acquisition
  // properties that make it worth counting. Email remains the ground truth for
  // "did a message arrive"; this event only answers "how many, and from where".
  CONTACT_MESSAGE_SENT: 'contact_message_sent',
  // In-app feature request (sidebar → "Request feature"), fired by the
  // server once the email to Iker is accepted. `has_why`, `length`.
  FEATURE_REQUEST_SENT: 'feature_request_sent',
  // Its twin, sidebar → "Report issue": a person reporting a defect from the
  // web app (an AI reports through MCP report_issue). Same properties.
  ISSUE_REPORT_SENT: 'issue_report_sent',
  // The one Help row that replaced the sidebar's four help links
  // (`help-menu.tsx`): fired when its menu opens, `surface: 'sidebar' |
  // 'sidebar_rail' | 'mobile'`. Picking an entry is still the $autocapture
  // click it always was, now tagged `help_item` (docs, support, report,
  // request) so the old rows and the new entries compare.
  HELP_MENU_OPENED: 'help_menu_opened',
  // The Agency card on /pricing: a fake door that measures whether agencies
  // want a plan before one is built. Its contact link carries `from=agency_card`.
  AGENCY_PLAN_CLICKED: 'agency_plan_clicked',

  // Sign-in funnel. The one gate to the product had no instrumentation at all:
  // both failure handlers in login/page.tsx discarded the Firebase error into a
  // toast, so a drop between /login and /home could not be attributed.
  // `sign_in_attempted` fires when the user submits; `magic_link_sent` marks the
  // email path reaching the inbox; `sign_in_completed` fires once a session is
  // established (Google in login/page.tsx, magic link in auth/finish); and
  // `sign_in_failed` carries the Firebase `reason` (or `allowlist_rejected`).
  // The AI connect screen (/oauth/consent) signs people in too and sends the
  // same events; `$pathname` tells the two apart. `magic_link_email_prompted`
  // is the link opening where the email is not remembered.
  SIGN_IN_ATTEMPTED: 'sign_in_attempted',
  MAGIC_LINK_SENT: 'magic_link_sent',
  MAGIC_LINK_EMAIL_PROMPTED: 'magic_link_email_prompted',
  // The emailed link reached the finish page. `link_id` is the same id
  // `magic_link_sent` carries, so opened / requested is a join on it and does
  // not depend on the two being the same PostHog person: a visitor without
  // stored cookies is a new anonymous person on every page, which broke a
  // join on the person (#3022). `same_browser` is false when
  // the browser does not remember the address (another device, a mail app, a
  // mail scanner). `resend` on `magic_link_sent` marks "send it again".
  MAGIC_LINK_OPENED: 'magic_link_opened',
  SIGN_IN_COMPLETED: 'sign_in_completed',
  SIGN_IN_FAILED: 'sign_in_failed',
  // A sign-in page loaded while a Google attempt begun under 10 minutes
  // earlier never reached an outcome (`lib/google-attempt.ts`, #3356): the
  // page was reloaded or reopened with the popup in flight (iPhone Safari
  // does this). `method: 'google'`, `seconds_since_attempt`, `in_a_row` (unfinished
  // attempts in a row, this one included; from 2 on iPhone/iPad the notice
  // leads with the email link, #3409). Fired once, when the page shows its
  // "didn't finish" notice; not a `sign_in_failed`, so failure rates keep
  // meaning what they meant.
  // The three Google events (attempted, failed, unfinished) carry
  // `auth_handler`: `same_origin` where the page serves Firebase's auth handler
  // itself, `firebaseapp` where the popup still runs it on firebaseapp.com
  // (`googleAuthHandler` in analytics.ts, #185).
  SIGN_IN_UNFINISHED: 'sign_in_unfinished',
  // The login page inside a social app's WebView, where Google sign-in cannot
  // run: `method` says whether we could hand off to the system browser by URL
  // scheme or had to fall back to telling the user where the menu item is.
  IN_APP_BROWSER_HANDOFF: 'in_app_browser_handoff',
  // A connect link from an AI assistant opened its handoff page
  // (`/connect/<platform>`). `action`: auto_continue (a computer, forwarded at
  // once), shown, continue, open_in_browser or copy_link. `in_app_browser` is
  // the first record of which browser these links open in.
  CONNECT_LINK_OPENED: 'connect_link_opened',

  // Activation.
  //
  // `mcp_consent_decided` is the browser's last look at the MCP funnel; the
  // approval that follows it is emitted by agent-service as
  // `ai_client_connected` (see agent-service/app/analytics/events.py). Both
  // key on the Firebase UID, so they join into one funnel.
  // Fires when the consent screen is shown, whether or not the visitor is
  // signed in yet. Without it, `mcp_consent_decided` only ever reports people
  // who reached a decision — someone who arrives from a connector, gets stuck
  // signing in, and never returns is invisible. That is exactly what happened
  // on 2026-08-02 when One Tap navigated a signing-up user away from the page,
  // and it was only found by hitting it in person.
  MCP_CONSENT_VIEWED: 'mcp_consent_viewed',
  MCP_CONSENT_DECIDED: 'mcp_consent_decided',
  // The one consent refusal with a recovery path, and a user outcome rather
  // than a defect. The authorization code lives 10 minutes; a signed-out
  // visitor who signs in inline (the emailed magic link especially) can take
  // longer, and the code is dead by the time they approve. The page counts
  // this instead of filing an $exception, and shows a restart screen. Its
  // volume is the size of the slow-sign-in hole in the activation funnel.
  MCP_CONSENT_EXPIRED: 'mcp_consent_expired',
  // "Not now" on the consent page: left without approving or denying. One
  // case is an app that keeps asking and can never receive the answer
  // (`repeat_note_shown`, see `oauth-consent-repeats.ts`).
  MCP_CONSENT_DISMISSED: 'mcp_consent_dismissed',
  // An AI connection ended from Settings → Connected apps (`via: settings`).
  // The agent service sends the same event for a client's own /oauth/revoke,
  // so one event counts every deliberate disconnect.
  AI_CLIENT_DISCONNECTED: 'ai_client_disconnected',
  // Settings › Security "Sign out everywhere": every browser session and AI
  // connection of the account ended at once. `ai_connections` is how many AI
  // clients were connected.
  SIGNED_OUT_EVERYWHERE: 'signed_out_everywhere',
  // The self-hosted relay (`agent-service/app/relay/`), all four sent by the
  // agent service with the connection (`selfhosted:<id>`) as `distinct_id`.
  // Counts only: `method`, `status`, `reason`, `instance_version`; never the
  // instance's address or anything relayed. `opened` on the consent page is the
  // browser's: someone chose "Use my self-hosted Antwork".
  SELF_HOSTED_RELAY_OPENED: 'self_hosted_relay_opened',
  SELF_HOSTED_RELAY_CONNECTED: 'self_hosted_relay_connected',
  SELF_HOSTED_RELAY_CALL: 'self_hosted_relay_call',
  SELF_HOSTED_RELAY_ERROR: 'self_hosted_relay_error',
  SELF_HOSTED_RELAY_DISCONNECTED: 'self_hosted_relay_disconnected',
  // The first-account step the consent page opens for an account with nothing
  // to post to (see `first-account-setup.ts`). `state` is `pick` or
  // `connected`; the connect itself is `social_account_connected`, server-side.
  // Viewed(pick) → platform_chosen → viewed(connected) is the funnel; skipped
  // is the deliberate exit, and the gap is the tabs closed without a word.
  FIRST_ACCOUNT_STEP_VIEWED: 'first_account_step_viewed',
  FIRST_ACCOUNT_PLATFORM_CHOSEN: 'first_account_platform_chosen',
  FIRST_ACCOUNT_SKIPPED: 'first_account_skipped',
  // The workspace renamed from the step's connected screen. A workspace is
  // named after its first account's handle automatically (#1720); this counts
  // the people who give it their brand's real name instead.
  WORKSPACE_RENAMED: 'workspace_renamed',
  // Team members (members are free; the owner pays). `workspace_id` and
  // `is_owner` on each. Sent → accepted is the invite funnel; removed and left
  // are the two ways out.
  WORKSPACE_INVITE_SENT: 'workspace_invite_sent',
  WORKSPACE_INVITE_ACCEPTED: 'workspace_invite_accepted',
  WORKSPACE_MEMBER_REMOVED: 'workspace_member_removed',
  WORKSPACE_LEFT: 'workspace_left',
  // An Agency owner or admin making a member an admin or an editor. `role` is the new one.
  WORKSPACE_MEMBER_ROLE_CHANGED: 'workspace_member_role_changed',
  // "Draft one like this" on Home's recent posts, the imported posts of a
  // connected account. `target` is where it opened (claude, chatgpt or
  // compose); `rank` is the post's position, best first.
  RECENT_POST_DRAFT_CLICKED: 'recent_post_draft_clicked',
  // The step before consent, and the only one we could not see.
  //
  // Every install path ends by handing the user to a third party — claude.ai's
  // connector modal, ChatGPT's Apps & Connectors screen, a terminal. After that
  // handoff we learn nothing until `mcp_consent_viewed` fires, and if the user
  // never gets that far we learn nothing at all. On 2026-08-16 a signup spent
  // 16 minutes on /connect-ai across two devices, tried ChatGPT then Claude,
  // and left without connecting; the only trace was $autocapture. A user who
  // tried hard and failed was indistinguishable from one who closed the tab.
  //
  // `ai_connect_attempted` marks the handoff. `ai_connect_stalled` fires when
  // the poll has not seen a client STALL_AFTER_MS after that handoff, which is
  // the actual drop-off this funnel was missing.
  //
  // A connect button outside the /automate pages also sends `page`, the path
  // it sits on (`/socials/all-at-once`, surface `socials_all_at_once`).
  AI_CONNECT_ATTEMPTED: 'ai_connect_attempted',
  AI_CONNECT_STALLED: 'ai_connect_stalled',
  // A connect button that opens Antwork's official listing in the client's own
  // directory (`src/lib/official-listings.ts`: Claude's plugin directory,
  // ChatGPT's app directory) was clicked. `client` is the client id and
  // `location` the button's place (`automate_hub`, `automate_hub_footer`,
  // `automate_leaf`, `automate_leaf_footer`, `socials_all_at_once`; in the app
  // `app_onboarding` and `app_install_panel`, the same values as `surface` in
  // that button's `ai_connect_attempted`, see `install-attempt.ts`). Sent next
  // to `ai_connect_attempted`, which also counts the buttons that open a
  // dialog or copy a URL.
  OFFICIAL_LISTING_CLICKED: 'official_listing_clicked',
  // The /automate leaf's Claude setup card after the handoff: the tab became
  // visible again after Connect and the card turned into the step tracker
  // (once per session), and which "Stuck?" answer the reader opened (`item`:
  // connectors | limit | platform). Both carry client_id, platform,
  // device_type and surface. Together they show where the handoff stalls.
  SETUP_RETURN_VIEWED: 'setup_return_viewed',
  SETUP_STUCK_OPENED: 'setup_stuck_opened',
  // The two aids in the install modal: the recorded walkthrough (started, not
  // finished — the start is the decision) and the first prompt offered once a
  // client lands. Both exist to be measured against the funnel above.
  AI_WALKTHROUGH_PLAYED: 'ai_walkthrough_played',
  AI_FIRST_PROMPT_COPIED: 'ai_first_prompt_copied',
  // A new account was held at its first workspace by the signup gate (`lib/signup-gate.ts`). `reason`: disposable_email | ip_velocity.
  SIGNUP_HELD: 'signup_held',
  // A heads-up to Iker (new signup, held signup, deletion request,
  // testimonial). The PostHog workflow "Admin notices" emails it; see
  // `src/lib/admin-notice.ts`. Captured person-less, on one fixed id.
  ADMIN_NOTICE: 'admin_notice',
  // One anonymised content benchmark group (platform x split: median and p75
  // of views, reach, engagement rate), written nightly by the daily rollup.
  // Person-less, on one fixed id, no account/workspace/post ids; see
  // `src/lib/content-benchmarks/`.
  CONTENT_BENCHMARK: 'content_benchmark',
  // An AI client reported what looks like an Antwork defect through MCP
  // `report_issue` (`src/lib/issue-reports.ts`). `group_key` is
  // `<tool>:<error code>`; `emailed` false means a throttle held the admin
  // notice, so count reports here, not in the inbox. `filed` says whether it
  // reached the private tracker, `tracker_issue` which issue it went into.
  MCP_ISSUE_REPORTED: 'mcp_issue_reported',
  // The tracker issue a user's `report_issue` went into was closed as fixed
  // and the fix is in a release (`src/lib/issue-tracker/fixed-reports.ts`).
  // Once per reporter per issue, on the reporter's person; the PostHog
  // workflow sends `emails/lifecycle/issue-report-fixed.ts`. `reference`
  // (`AW-<n>`), `reports`, `release`, `reported_on_en` / `reported_on_es`.
  ISSUE_REPORT_FIXED: 'issue_report_fixed',
  // A public page's Markdown twin was served (#3378, `app/api/page-markdown`):
  // `path`, `locale`, `via` (suffix: `<page>.md` | accept: `Accept:
  // text/markdown`), `agent` (the product family, e.g. Claude-User | GPTBot |
  // Googlebot | curl | browser | other) and `agent_kind` (assistant: an AI
  // fetching for a person | crawler | client: a script | unknown), both from
  // the user agent in `src/lib/page-markdown/agents.ts` (#3678). Only a 200
  // for a page with a twin counts, so stray `.md` probes are not in it.
  // Captured person-less on one fixed id, with no IP.
  PAGE_MARKDOWN_SERVED: 'page_markdown_served',
  // An AI's upload address for a post expired with no file, and the post still
  // has no media (`src/lib/media/upload-miss.ts`). Once per post. The PostHog
  // workflow "Activation — media upload missed" emails a link to add it.
  MEDIA_UPLOAD_MISSED: 'media_upload_missed',
  // A ChatGPT send held until its image arrives (#3555, `src/lib/posts/awaiting-media.ts`):
  // `post_id`, `workspace_id`, `platform`, `send_action` publish|schedule,
  // `renewed` (sent again while already held).
  POST_AWAITING_MEDIA: 'post_awaiting_media',
  // Media reached a held post and the send ran, or did not: `sent`, `outcome`
  // publishing|scheduled|pending_approval|approval_expired|refused,
  // `refusal_code`, `waited_seconds`, plus the fields above.
  POST_AWAITING_MEDIA_RELEASED: 'post_awaiting_media_released',
  // The composer's "Crop to fit" / "Fit with background" on an image the
  // platform refused for its aspect ratio (`/api/workspace/[id]/media/fit`).
  // `mode` crop|pad, `platform`, `fitted_count` (0 = nothing could be fitted),
  // `note_reasons` why an image was left as it was. MCP's `add_media(fit=…)`
  // is counted in `$mcp_tool_call`.
  MEDIA_FIT_APPLIED: 'media_fit_applied',
  // The intent half of the pair below, emitted by the connect route just before
  // it hands the user to the provider's consent screen.
  //
  // Without it `social_account_connected` has no denominator, and the two
  // diagnoses it has to separate need opposite fixes. For a user with a workspace and no
  // social account, nothing could say whether they never clicked Connect (a first-run problem
  // — they never found
  // it) or clicked and bounced off the provider (a scope/consent problem —
  // LinkedIn alone requests nine scopes, including partner-gated
  // rw_organization_admin, which asks a solo creator for admin rights over
  // company pages they may not have).
  //
  // started >> connected means the consent screen is the wall. started ≈ 0 means
  // the button is. The callbacks were verified not to be throwing, so this is
  // the only remaining way to tell them apart.
  // The step before `social_connect_started`, and the one that tells the two
  // readings of `started ≈ 0` apart.
  //
  // That comment below says a near-zero `started` means "the button is the
  // wall", but it cannot say WHICH wall: a user who never found the platform
  // grid and a user who found it and did not pick a platform both emit
  // nothing. On 2026-09-19 a signup clicked the topbar's Connect
  // account 4s after landing, never emitted `social_connect_started`, and
  // left 6s later; the only trace was $autocapture, and the funnel showed the
  // same shape it would have shown had they never clicked at all.
  //
  // Named for the product fact, not the button — `source` carries which of
  // the three affordances was used, so a redesign that moves them does not
  // rename the event. Symmetric with `account_paywall_reached`: step zero of
  // its funnel, fired before the user has committed to anything.
  SOCIAL_PICKER_REACHED: 'social_picker_reached',
  // The LinkedIn/YouTube account picker closed without connecting. `reason` is
  // the exit (`close_button`, `cancel`, `escape_or_overlay`), with
  // `selected_count` / `account_count` to tell "nothing I wanted was there"
  // from "I changed my mind". Not emitted when the account load fails; that is
  // `flow_failure`.
  SOCIAL_PICKER_DISMISSED: 'social_picker_dismissed',
  // The claude.ai skill ZIP, downloaded from Connections. (/docs/skills links
  // it too, from a server component; $autocapture has that click.)
  // GitHub counts the asset's downloads too, but cannot say who: this is the
  // half that joins a download to a person, so "did skill users post more"
  // has an answer.
  CLAUDE_SKILL_DOWNLOADED: 'claude_skill_downloaded',
  // The "Is your Instagram a Professional account?" step in front of the
  // Instagram connect. `answer` is `continue` or `not_yet`; a `not_yet` is a
  // personal account caught before Instagram's login turned it away.
  SOCIAL_CONNECT_PREREQ_ANSWERED: 'social_connect_prereq_answered',
  SOCIAL_CONNECT_STARTED: 'social_connect_started',
  // Emitted by the OAuth callback that writes the account, NOT the browser.
  // It used to fire from whichever page the browser happened to land on, and
  // the eight callbacks redirect to three different destinations — so six of
  // eight platforms emitted nothing at all, and the `/home` emitter was
  // unreachable because no callback ever redirected there.
  SOCIAL_ACCOUNT_CONNECTED: 'social_account_connected',
  SOCIAL_CONNECT_FAILED: 'social_connect_failed',
  // The third way a connect ends, and the only one the server cannot see: the
  // user left the provider's screen without it ever calling us back (back
  // button, a closed login page). Browser-side because nothing else observes
  // it — lossy behind ad blockers, like `account_checkout_abandoned`'s
  // `returned` leg. Without it `social_connect_started` with no partner was
  // indistinguishable from an event we forgot to emit.
  //
  // Since 2026-10-19 also emitted server-side by /api/cron/connect-sweep from
  // `social_connect_attempts`, for any attempt still open 30 minutes on, on
  // every surface (MCP links, closed tabs, the picker). Those carry
  // `detected_by: 'server_sweep'` and a `stage`; the browser's carry neither,
  // so one attempt can produce both — split on `detected_by`.
  SOCIAL_CONNECT_ABANDONED: 'social_connect_abandoned',
  POST_CREATED: 'post_created',
  // Emitted by the Cloud Tasks publish worker, NOT the browser. It is the only
  // place a post genuinely goes out, and it runs long after any page is open.
  // `trigger` is now | scheduled | retry. `retry` means a failed post was
  // re-queued (`requeueFailedPost`), and `retry_surface` says by whom: web |
  // mcp | api | slack | internal_retry (Antwork's own retry of a failure on
  // its side); null on any other send (#3041). `post_publish_failed` carries
  // the same two.
  POST_PUBLISHED: 'post_published',
  // A published post's text changed on the platform itself (`editPublishedPost`),
  // from the post details dialog, MCP `update_post` or `PATCH /api/v1/posts/{id}`.
  // `edit_surface` says which; `platform` where.
  POST_EDITED_LIVE: 'post_edited_live',
  // The user's TikTok choices for one post were accepted. `via`: `reuse` (a yes
  // to their last settings, `useLast`), `answered` (each choice given) on a
  // chat or API send (`caller`: mcp | api), `bulk_reuse` (the same tap in the
  // Drafts tab's batch panel, #3053), or `composer_reuse` (the
  // composer's "use my last settings" tap), or `send_to_app` (finish it in the
  // TikTok app instead, `{sendToApp: true}`). Measures how fast the
  // `tiktok_choices_needed` round trip resolves.
  TIKTOK_SETTINGS_CONFIRMED: 'tiktok_settings_confirmed',
  // A TikTok post's video went to the creator's TikTok app to finish there
  // (`sendToApp`, the publish worker). Never `post_published`: the creator
  // still has to post it in the app. Same `trigger` / `created_via` /
  // `lateness_seconds` as `post_published`.
  TIKTOK_SENT_TO_APP: 'tiktok_sent_to_app',
  // Per-upload consent for YouTube (`platforms/youtube/consent.ts`). Server-side.
  // `youtube_consent_requested`: a YouTube send waits for the channel owner's
  // yes, either asked in the AI chat (`youtube_consent_needed`, `reason: chat`,
  // `posts_count`) or held for approval in Antwork (`reason`: routine,
  // recurrence, automatic, publish_check). `youtube_consent_given`: the yes,
  // per post, with `source` (chat | app | composer), `client` and
  // `posts_count` (how many posts one answer covered). `youtube_consent_invalidated`:
  // an edit to the video, title, description, visibility, made-for-kids or
  // disclosure voided a consent (`surface`). `youtube_consent_email_sent`:
  // the owner's "N YouTube videos ready to approve" email.
  YOUTUBE_CONSENT_REQUESTED: 'youtube_consent_requested',
  YOUTUBE_CONSENT_GIVEN: 'youtube_consent_given',
  YOUTUBE_CONSENT_INVALIDATED: 'youtube_consent_invalidated',
  YOUTUBE_CONSENT_EMAIL_SENT: 'youtube_consent_email_sent',

  // Videos approved on the YouTube page (`src/lib/youtube-uploads/`), which are
  // not posts and never send `post_*` events. `youtube_upload_approved`: one
  // video's approval (`now`: at once; `edited`: a new approval of one already
  // approved). `youtube_upload_canceled`: taken back before it went up.
  // `youtube_upload_published` and `youtube_upload_failed` (`problem`: what the
  // owner has to do) are its outcomes.
  YOUTUBE_UPLOAD_APPROVED: 'youtube_upload_approved',
  YOUTUBE_UPLOAD_CANCELED: 'youtube_upload_canceled',
  YOUTUBE_UPLOAD_PUBLISHED: 'youtube_upload_published',
  YOUTUBE_UPLOAD_FAILED: 'youtube_upload_failed',
  // One of the YouTube page's emails to the owner (`kind`: `reminder`, `failure` or `summary`).
  YOUTUBE_PAGE_EMAIL_SENT: 'youtube_page_email_sent',

  // Recurring posts and the evergreen queue (`src/lib/posts/recurrence/`).
  // `recurrence_created` when a post is set to repeat or marked evergreen
  // (`kind`, `platform`, `set_surface`); the hourly cron then records each post
  // it makes (`recurrence_occurrence_created` for a repeat,
  // `evergreen_slot_filled` for the evergreen queue) and each one it could not
  // (`recurrence_occurrence_skipped`, `reason`: duplicate_post, daily_cap_reached,
  // no_posting_slots, missed, plan, source_deleted, …).
  RECURRENCE_CREATED: 'recurrence_created',
  RECURRENCE_OCCURRENCE_CREATED: 'recurrence_occurrence_created',
  RECURRENCE_OCCURRENCE_SKIPPED: 'recurrence_occurrence_skipped',
  EVERGREEN_SLOT_FILLED: 'evergreen_slot_filled',

  // Revenue. All emitted by the Stripe webhook, which is the only place these
  // are true and does not need the user to have a browser open.
  //
  // No event for `invoice.payment_succeeded`: recurring revenue lives in
  // Stripe, and duplicating every renewal here would inflate active-user counts
  // with people who did nothing. That handler updates the person instead.
  SUBSCRIPTION_STARTED: 'subscription_started',
  SUBSCRIPTION_CHANGED: 'subscription_changed',
  SUBSCRIPTION_CANCELLED: 'subscription_cancelled',
  PAYMENT_FAILED: 'payment_failed',

  // A failed renewal on a paid plan (`billing/past-due.ts`), measured from the
  // failure to the recovery. `payment_failed_notice` once per failed invoice
  // (never per retry), the trigger of the "update your card" email, with the
  // plan, the grace's end and the link that pays the invoice;
  // `past_due_banner_shown` once a day per browser while the in-app banner
  // is on screen; `past_due_update_clicked` from its button (`target`:
  // `invoice` or `portal`); `payment_recovered` from the server when the
  // subscription is paid again, with `days_to_recover` and `within_grace`.
  // `payment_failed_reminder` the two follow-ups to the notice, from the
  // hourly sweep while the invoice is still open (`billing/past-due-reminders.ts`):
  // `stage` `reminder` (about three days later) or `last_call` (the day
  // before the grace ends), with `email_number` 2 or 3 and the notice's facts.
  PAYMENT_FAILED_NOTICE: 'payment_failed_notice',
  PAYMENT_FAILED_REMINDER: 'payment_failed_reminder',
  // The grace ended unpaid (`billing/past-due-sweep.ts`): the accounts above
  // Free's were paused and their scheduled posts held as drafts. Once per
  // failure (`pastDuePausedNotifiedAt`); `payment_recovered` then carries
  // `after_pause: true` for the "you're back" email. And when Stripe cancels
  // the plan after its last retry, `subscription_ended_unpaid`
  // (`syncProSubscription`), the "your plan ended" email.
  PAST_DUE_ACCOUNTS_PAUSED: 'past_due_accounts_paused',
  SUBSCRIPTION_ENDED_UNPAID: 'subscription_ended_unpaid',
  PAST_DUE_BANNER_SHOWN: 'past_due_banner_shown',
  PAST_DUE_UPDATE_CLICKED: 'past_due_update_clicked',
  PAYMENT_RECOVERED: 'payment_recovered',

  // Per-account billing — the current billing model.
  //
  // Deliberately NOT the four names above. Those are the legacy plan events,
  // and a grandfathered user holds subscriptions in both models at once; one
  // set of names would fuse two pricing models into a single number nobody
  // could take apart afterwards.
  //
  // The four above were starved: every handler that emits them returned early
  // the moment it saw a per-account subscription, so the live money path
  // emitted none of them.
  //
  // What these do NOT do is restate Stripe. Its warehouse is synced into this
  // project (`stripe.subscription`, `stripe.invoice`, the revenue views), so
  // it is authoritative for money and these carry none: no amount, no MRR, no
  // price. They carry what Stripe structurally cannot see — intent, the
  // surface that prompted it, and drop-off. A checkout never started leaves
  // no trace in Stripe whatsoever.
  //
  // ACCOUNT_PAYWALL_REACHED is funnel step zero: the allowance crossed and a
  // price shown. It fires before the user has a Stripe customer at all, so
  // someone who sees the price and turns around is invisible without it.
  //
  // ACCOUNT_CHECKOUT_ABANDONED covers all three ways that happens — the user
  // returns via the cancel URL (browser, immediate), the session expires
  // (webhook, ~24h), or the nightly sweep releases it (cron, 48h). The
  // browser leg is lossy behind ad blockers by design; the other two are the
  // backstop.
  //
  // ACCOUNT_BILLING_ACTIVATED is the terminal step for BOTH the checkout path
  // and the silent one — a user with a card on file crosses the allowance and
  // is charged with no checkout at all. `via` separates them. In Stripe that
  // second path is an unattributed quantity bump indistinguishable from our
  // own nightly reconcile repair.
  ACCOUNT_PAYWALL_REACHED: 'account_paywall_reached',
  ACCOUNT_CHECKOUT_STARTED: 'account_checkout_started',
  ACCOUNT_CHECKOUT_ABANDONED: 'account_checkout_abandoned',
  ACCOUNT_BILLING_ACTIVATED: 'account_billing_activated',
  // The choice made in `PaywallDialog` (`action`: add | swap | later), which an
  // OAuth connect past the allowance opens instead of jumping to Checkout.
  // `account_checkout_started` follows an `add`; nothing in Stripe follows the
  // other two, so this is the only record of them.
  ACCOUNT_PAYWALL_CHOICE: 'account_paywall_choice',

  // Free / Pro / Business / Scale / Agency plans (pricing v2). The `pro_` names mean "a paid
  // plan", and each carries `plan` (builder | business | scale | agency).
  // `pro_checkout_started` → `pro_subscribed` (`during_trial`) is the
  // conversion; `pro_ended` the churn; `plan_changed` a move between paid
  // plans or between monthly and yearly; `plan_cancel_scheduled` /
  // `plan_cancel_undone` the move to Free at period end, from the plan page;
  // `plan_cancel_scheduled` carries `cancel_reason` (a `CANCEL_REASONS` id, or
  // `skipped`) and `cancel_feedback` when text was given (`billing/cancel-reason.ts`). The trial is a date, not a Stripe object, so
  // `pro_trial_ending` (2 days before the end) and `pro_trial_ended` come from the daily
  // trial sweep and drive the trial emails. `trial_started` is the one trial
  // an account gets (`trial_plan`, `trial_days`, `source`: signup | choice);
  // `trial_plan_switched` a trial moved to another plan, same end date
  // (`from`, `to`). `plan_accounts_paused` counts accounts paused above a
  // tier's limit. `pro_checkout_started` and `pro_subscribed` carry
  // `offer: 'trial_end_monthly'` when the trial's first month off went on,
  // `offer: 'trial_end_yearly'` when its first year off did
  // (`billing/trial-end-offer.ts`).
  // X link credits (`x-link-credits.ts`): a pack's checkout opened, and the
  // credits added once Stripe confirmed the payment (`packs`, `credits`).
  X_LINK_CREDITS_CHECKOUT_STARTED: 'x_link_credits_checkout_started',
  X_LINK_CREDITS_PURCHASED: 'x_link_credits_purchased',
  PRO_CHECKOUT_STARTED: 'pro_checkout_started',
  PRO_SUBSCRIBED: 'pro_subscribed',
  PRO_ENDED: 'pro_ended',
  PLAN_CHANGED: 'plan_changed',
  PLAN_CANCEL_SCHEDULED: 'plan_cancel_scheduled',
  PLAN_CANCEL_UNDONE: 'plan_cancel_undone',
  // The cancellation emails (#3394, `billing/subscription-cancel-notices.ts`).
  // `subscription_cancel_scheduled` when a paid plan is first set to end at
  // its period end, from the plan page or Stripe's portal alike (the webhook
  // and our own path both land in `syncProSubscription`), once per period;
  // `subscription_ending` from the hourly sweep `CANCEL_ENDING_NOTICE_DAYS`
  // before that end, while Stripe still says it ends. The end itself reuses
  // `subscription_cancelled` (`billing_model: 'plans'`, with what changed).
  SUBSCRIPTION_CANCEL_SCHEDULED: 'subscription_cancel_scheduled',
  SUBSCRIPTION_ENDING: 'subscription_ending',
  TRIAL_STARTED: 'trial_started',
  TRIAL_PLAN_SWITCHED: 'trial_plan_switched',
  PRO_TRIAL_ENDING: 'pro_trial_ending',
  /** After the notice, the drop got worse: more accounts to pause or posts to move. Once. */
  PRO_TRIAL_ENDING_UPDATED: 'pro_trial_ending_updated',
  PRO_TRIAL_ENDED: 'pro_trial_ended',
  // The in-app countdown banner (`trial-ending-banner.tsx`) was on screen,
  // once per trial end per tab session, with `days_left`, `kind` and
  // `price_copy` (the `trial-price-copy` flag's arm).
  TRIAL_BANNER_VIEWED: 'trial_banner_viewed',
  // The review bonus (`billing/review-bonus.ts`): 3 more trial days, once, for
  // an honest review. `review_offer_shown` with `placement`
  // (`offer-placement.ts`): `card` once per tab session the card was on
  // screen, `email` when the trial ending email offers it, `mcp` / `api` the
  // first time a tool or API result carries it (`trialNotice.offers`);
  // `review_offer_clicked` with `site` (`testimonial` or an external site's
  // id) and `placement` (`card`, or the `?placement=` of the email or AI link
  // that opened the testimonial page); `review_bonus_granted` with `site`, `has_link`,
  // `days`, from the server when the trial end moved. `testimonial_submitted`
  // is any in-app testimonial (`rating`, `review_bonus`: it granted the bonus).
  // The trial-end offers (`billing/trial-end-offer.ts`): the first month off
  // (`trial_end_monthly`) and, when its setting is on, the first year off
  // (`trial_end_yearly`), from 2 days before the trial ends to 48 hours
  // after. `trial_offer_shown` with `placement` (`banner` once per deadline
  // per browser, `email` when the trial ending or ended email carries it,
  // `mcp` / `api` the first time a tool or API result carries it; not
  // `surface`, which every event already carries as app, mcp or api),
  // `offers` (the options shown) and `percent_off` / `yearly_percent_off`;
  // `trial_offer_clicked` from the server when a checkout opens inside the
  // window, with `plan` (`monthly` or `yearly`), `offer` (the one the
  // checkout took, absent at list price) and `placement` (the link's
  // `?placement=`: `email`, `mcp`, `api`; else `email` for an email's
  // campaign, `app` otherwise); `trial_offer_redeemed` with `offer` and
  // `plan` when the discounted subscription went live (the account's one
  // redemption, either offer).
  TRIAL_OFFER_SHOWN: 'trial_offer_shown',
  TRIAL_OFFER_CLICKED: 'trial_offer_clicked',
  TRIAL_OFFER_REDEEMED: 'trial_offer_redeemed',
  // The holiday sale (`billing/holiday-offer.ts`): 50% off the first year of
  // any yearly plan until 31 December, `offer: 'holiday_yearly'` on all of
  // them, measured apart from the trial-end offers. `promo_offer_shown` from
  // the browser once per deadline (`placement: 'top_bar'`, the bar above every
  // page's header); `promo_offer_clicked` from the server when a yearly
  // checkout opens with its coupon (`placement` as on `trial_offer_clicked`),
  // and from the browser on the top bar's link (`placement: 'top_bar'`).
  // `pro_checkout_started` and `pro_subscribed` carry the same `offer`.
  PROMO_OFFER_SHOWN: 'promo_offer_shown',
  PROMO_OFFER_CLICKED: 'promo_offer_clicked',
  REVIEW_OFFER_SHOWN: 'review_offer_shown',
  REVIEW_OFFER_CLICKED: 'review_offer_clicked',
  REVIEW_BONUS_GRANTED: 'review_bonus_granted',
  TESTIMONIAL_SUBMITTED: 'testimonial_submitted',
  // A paid plan went live and the posts the drop to Free moved to draft
  // (`trialHeldAt`) went back on schedule: `restored`, `past`, `still_paused`,
  // `refused` (`billing/restore-held-posts.ts`).
  TRIAL_HELD_POSTS_RESTORED: 'trial_held_posts_restored',
  // From the same hourly sweep, `FOUNDING_OFFER_NOTICE_DAYS` (8) before `foundingOfferEndsAt`, to anyone
  // who can still take the founding offer (on the trial, or paying monthly).
  // Drives the "your 50% off ends soon" email.
  FOUNDING_OFFER_ENDING: 'founding_offer_ending',
  // From the same sweep, to the users the plans migration moved: their
  // unlimited posts end (`freeGraceEndsAt`). 3 days before, then on the day.
  FREE_GRACE_ENDING: 'free_grace_ending',
  FREE_GRACE_ENDING_TODAY: 'free_grace_ending_today',
  // Within the hour after it: the queue past Free went back to draft, as at a trial's end.
  FREE_GRACE_ENDED: 'free_grace_ended',
  PLAN_ACCOUNTS_PAUSED: 'plan_accounts_paused',
  // AppSumo codes (`billing/appsumo.ts`, #2878): a code redeemed on /appsumo,
  // which raises the lifetime plan (`plan`: pro, business, scale, agency;
  // `codes`: 1 to 4), and a refunded code taken back (`plan` after it, `free` from the last).
  LIFETIME_CODE_REDEEMED: 'lifetime_code_redeemed',
  LIFETIME_CODE_REFUNDED: 'lifetime_code_refunded',
  // The owner picked which accounts their plan keeps active (Connections, `choose-active-accounts.ts`).
  ACTIVE_ACCOUNTS_CHOSEN: 'active_accounts_chosen',

  // The churn signal, and the partner of `social_account_connected`.
  //
  // Emitted by the disconnect route rather than the browser because billing
  // state must not be client-writable — which is why that route exists at all.
  // Disconnecting INSIDE the free allowance moves no Stripe quantity and so
  // produces nothing in Stripe at all, yet it is the purest churn intent the
  // product has.
  SOCIAL_ACCOUNT_DISCONNECTED: 'social_account_disconnected',
  // The user deleted their Antwork account (not a social account — those are
  // the `account_*` billing events). Server-side, with the optional reason from
  // the confirm step and a little context, captured before the data goes.
  USER_ACCOUNT_DELETED: 'user_account_deleted',
  // REST API interest, server-side: a key minted, and the first request it
  // authenticates. Added 2026-10-07 because the only signal of API use was a
  // `lastUsedAt` timestamp nobody looked at.
  API_KEY_CREATED: 'api_key_created',
  API_KEY_FIRST_USED: 'api_key_first_used',
  // One per authenticated `/api/v1/*` call: `endpoint` (route template),
  // `status`, `ok`, `error_code`, `key_id`, `duration_ms`. Added 2026-10-28
  // because nothing said whether a post came through the API
  // (`api-v1/request-analytics.ts`).
  API_REQUEST: 'api_request',
  // Outbound webhooks (`src/lib/webhooks/`), server-side. A delivery that
  // ended undelivered after its retries, and an endpoint switched off after
  // DISABLE_AFTER_CONSECUTIVE_FAILURES of them. A receiver's server failing is
  // a product outcome, never an `$exception`.
  WEBHOOK_DELIVERY_FAILED: 'webhook_delivery_failed',
  WEBHOOK_ENDPOINT_DISABLED: 'webhook_endpoint_disabled',
  // Slack (`src/lib/slack/`), server-side. Connected (`kind`: app or webhook)
  // and removed from the workspace's Slack page; a button used in Slack
  // (`action`, `kind`, `posts`, `refused`); a connection switched off after a
  // fatal Slack error or a day of failing. Slack failing is a product outcome.
  SLACK_CONNECTED: 'slack_connected',
  SLACK_DISCONNECTED: 'slack_disconnected',
  SLACK_ACTION: 'slack_action',
  SLACK_CONNECTION_DISABLED: 'slack_connection_disabled',

  // A connection died on its own, which is different from a user ending it.
  //
  // Emitted by the nightly refresh cron, once per account whose refresh failed.
  // That job deliberately does NOT name its counters `attempted`/`failed`,
  // because the cron dead-run and failure-rate metrics would then fire every night
  // — a user revoking our app is not this job failing, and the comment in
  // `api/cron/refresh-tokens` argues that correctly.
  //
  // The consequence was that nothing counted it at all: an expired token could
  // fail to refresh every night with no alert, no event, and no dashboard. This is the tier the AGENTS.md table already assigns it —
  // "token expired" is listed there as a product event, wanting a dashboard
  // rather than a pull request.
  //
  // Deliberately NOT an `$exception`. There is no line of our code to change
  // when someone revokes access in LinkedIn's settings.
  SOCIAL_ACCOUNT_TOKEN_EXPIRED: 'social_account_token_expired',

  // The warning, while reconnecting still costs the user nothing.
  //
  // `..._TOKEN_EXPIRED` fires on refresh failure, which is at or after death —
  // and on Instagram death is permanent, since a token not refreshed inside its
  // 60 days can never be refreshed again. By then the only remedy is the user reconnecting,
  // and accounts reached that state before anyone noticed.
  //
  // Emitted once per account per health-check run, from `api/cron/health-check`,
  // when the daily probe finds a token inside its expiry window. That job
  // already computes and persists `tokenHealthStatus` and already holds the
  // owner, platform and account name, and its own code annotates the gap:
  // `log.warn('account needs reconnection, user not notified', …)`.
  //
  // This is the trigger for a PostHog workflow, which is where lifecycle email
  // already lives here — four are running with no failures. Unlike
  // those four it must NOT mask per person for three years: reconnection
  // recurs, every 60 days on some platforms. Mask per person and platform, for
  // about one token cycle.
  SOCIAL_ACCOUNT_TOKEN_EXPIRING: 'social_account_token_expiring',

  // The middle of the publish funnel, emitted server-side by
  // `api/posts/create` so it covers the MCP path as well as the browser.
  //
  // Without it the funnel had no middle: `post_created` fires only in the
  // compose page, `post_published` only in the publish worker, and nothing
  // accounted for the posts in between. A post that is created, scheduled, and simply waiting was indistinguishable
  // from one that was silently dropped.
  POST_SCHEDULED: 'post_scheduled',

  // Approvals (Agency, `requireApproval` on the workspace). Server-side only.
  // `post_approval_requested` is a send `commitPost` held for a person to
  // approve, with `intent` (`now` or `at`); `post_approved` and
  // `post_changes_requested` are that person's answer (`approve-post.ts`),
  // with `via` (`app` or `client_link`).
  POST_APPROVAL_REQUESTED: 'post_approval_requested',
  POST_APPROVED: 'post_approved',
  POST_CHANGES_REQUESTED: 'post_changes_requested',

  // Client links (Agency, `lib/client-links/`). Server-side, on the workspace
  // owner's person. `client_link_opened` is the public page opened (once per
  // ten minutes per link); `client_approval_email_sent` is the hourly-at-most
  // "posts waiting for your approval" email to the client. A connect started
  // from a link is `connect_link_opened` with `connect_surface: 'client_link'`.
  CLIENT_LINK_CREATED: 'client_link_created',
  CLIENT_LINK_REVOKED: 'client_link_revoked',
  CLIENT_LINK_OPENED: 'client_link_opened',
  CLIENT_APPROVAL_EMAIL_SENT: 'client_approval_email_sent',
  // The monthly report (`lib/client-links/report*.ts`): the report page viewed
  // from a link (every view, with its `month`), and the email on the 1st.
  CLIENT_REPORT_VIEWED: 'client_report_viewed',
  CLIENT_REPORT_EMAIL_SENT: 'client_report_email_sent',

  // The post-signup setup sequence.
  //
  // ONBOARDING_STEP is per step, carrying the step key and whether it was done
  // or skipped, so the drop-off inside the sequence is visible rather than just
  // its outcome. ONBOARDING_FINISHED closes it out once per account, emitted
  // server-side from `api/user/onboarding` alongside the durable stamp.
  //
  // This is the step that decides whether a signup becomes a user: an account can reach a
  // workspace and connect nothing. Measuring it
  // from the browser is how `sign_up` and `social_account_connected` both ended
  // up with no data, so the closing event is server-side by construction.
  ONBOARDING_STEP: 'onboarding_step',
  ONBOARDING_FINISHED: 'onboarding_finished',
  // Web onboarding v2 (`web-onboarding-flow.tsx`, flag `web-onboarding-v2`),
  // each with `step`, `step_number` and `flow: 'v2'`: a page on screen, a page
  // passed with its answer or its setup done, and a page passed with Skip
  // (`via`: `skip_step`, or `skip_for_now` for leaving the flow). The answer
  // itself is `onboarding_answer_saved`, server-side from `api/user/onboarding`
  // (`outcome: 'progress'`), with `step` and the value.
  ONBOARDING_STEP_VIEWED: 'onboarding_step_viewed',
  ONBOARDING_STEP_COMPLETED: 'onboarding_step_completed',
  ONBOARDING_SKIPPED: 'onboarding_skipped',
  ONBOARDING_ANSWER_SAVED: 'onboarding_answer_saved',
  // The source question alone, answered on the MCP consent screen by people
  // who sign up inside their AI and may never open the app. Server-side, from
  // `api/user/onboarding` with `outcome: 'found_via'`; sets `found_via` once.
  FOUND_VIA_ANSWERED: 'found_via_answered',

  // Plan limits.
  //
  // Emitted from exactly one function (`recordQuotaOutcome` in quota-helpers) and
  // only from this side. Every MCP commit path round-trips to a Next.js route, so
  // the agent service never needs its own emitter and the double-count problem
  // that dogged `sign_up` cannot arise here.
  //
  // Fires only when a limit is actually hit, so volume tracks refusals rather than
  // every successful post. `quota_surface` distinguishes MCP from web, which is
  // the breakdown that matters: enforcement used to cover only the web create route,
  // while posts are created on every surface.
  //
  // It went out as `surface` until 2026-08-31 — a name `captureServer` reserves
  // and overwrites with `app` — so every event before that date carries the
  // wrong value and the breakdown this comment describes was never available.
  // Do not read `surface` on this event; it is `app` for all history.
  QUOTA_LIMIT_REACHED: 'quota_limit_reached',

  // Breakage
  POST_PUBLISH_FAILED: 'post_publish_failed',

  /**
   * A post went out but its first comment did not
   * (`platformMetadata[accountId].firstComment`, `comments/first-comment.ts`).
   *
   * Product event, not `$exception`: the usual reasons are a connection that
   * predates the comment permission or a network refusing the comment. `reason`
   * is `FirstCommentFailure`. The post itself is counted by `post_published`,
   * which carries `first_comment` (posted / skipped / failed).
   */
  FIRST_COMMENT_FAILED: 'first_comment_failed',
  // An X thread chain that stopped partway: the first post is live, a reply
  // was refused (`platformStatus.x.thread.failedPart`). A product outcome, never
  // an $exception (#2722).
  THREAD_CHAIN_INCOMPLETE: 'thread_chain_incomplete',

  /**
   * One account was dropped from a post before anything was written for it.
   *
   * A product event, not an `$exception`: every reason is a real-world outcome
   * we want to count — dead token, text over the platform's limit, media the
   * platform will not take. Per AGENTS.md's tiering these need a dashboard,
   * not a pull request.
   *
   * It exists because `reject()` in `/api/posts/create` had NINE reasons and
   * emitted nothing at all. When a post to two accounts reached only one on
   * 2026-09-07, there was no way to tell afterwards whether the second had
   * been refused and why, or had never been sent — the post document is never
   * created, so nothing else records it either.
   */
  POST_TARGET_REJECTED: 'post_target_rejected',
  CLIENT_FLOW_FAILED: 'client_flow_failed',
  /**
   * The browser got a 4xx or 5xx from our own `/api/*` (#2910): `route` (ids
   * collapsed to `:id`), `method`, `status`, the body's `code` when it sent
   * one. Every fetch, not only the ones written to report: the Connect button
   * disabled for trial users (#2903) was a silent `null` nobody reported.
   * Throttled per route and status (`client-api-errors.ts`), which also sets
   * `code: not_workspace_member` on a workspace link the account cannot open.
   */
  CLIENT_API_ERROR: 'client_api_error',

  // Queue import (`src/lib/posts/import/`, the Posts page's "Import CSV"):
  // a file from another scheduler confirmed in the preview, then its outcome.
  // `preset` (metricool|buffer|hootsuite|pinterest|publer|generic), `rows`,
  // `mode` (draft|schedule); completed adds `sent`, `succeeded`, `partial`,
  // `failed` and `skipped` (rows the preview refused). Client-side.
  QUEUE_IMPORT_STARTED: 'queue_import_started',
  QUEUE_IMPORT_COMPLETED: 'queue_import_completed',

  // Routines (`src/lib/routines/`): a cadence and a brief the user's own AI
  // follows on its schedule. Server-side. `routine_created` with `mode`,
  // `cadence_kind`, `accounts`, `max_posts_per_run`; `routine_run_recorded`
  // with `phase` (started|drafted|scheduled|published), `client`, `posts`,
  // `scheduled`, `published`; `routine_run_missed` when a due time passed its
  // grace window with no run (hourly cron), with `due_at` and `mode`.
  ROUTINE_CREATED: 'routine_created',
  ROUTINE_RUN_RECORDED: 'routine_run_recorded',
  ROUTINE_RUN_MISSED: 'routine_run_missed',
  /** Antwork started a routine's run in the user's AI (`src/lib/routines/fire.ts`): trigger, delivered. */
  ROUTINE_FIRED: 'routine_fired',
  /** Antwork could not start a routine's run: `reason` (token_invalid, no_subscriptions, expired, gave_up, …). */
  ROUTINE_FIRE_FAILED: 'routine_fire_failed',
  /**
   * The "routines did not run" email's trigger (`src/lib/routines/miss-digest.ts`):
   * at most one a day per person, from the hourly check, listing every routine
   * that missed since the last one. `routines_count`, `routines[]` (each with
   * the `routineAlertProps`, `routine_id`, `workspace_id`, `missed_count`,
   * `due_at`), and the latest routine's fields at the top level.
   */
  ROUTINE_MISSED_DIGEST: 'routine_missed_digest',
  /**
   * Ahead of a ChatGPT routine's run, the hourly check found ChatGPT is not
   * subscribed (`src/lib/routines/listen-check.ts`): once per due time, with
   * `due_at`, `minutes_ahead` and the `routineAlertProps` an email would need.
   */
  ROUTINE_NOT_LISTENING: 'routine_not_listening',

  // The second-network offer after a workspace's first published post (#3626,
  // `src/lib/posts/second-network-offer.ts`, flag `second-network-offer`).
  // `surface` mcp|web, `offer` connect|draft, `platform` (the network offered;
  // for a connect, the one picked, so null on `shown`), `published_platform`,
  // `variant` and `$feature/second-network-offer`. Shown: web from the browser
  // once per workspace, MCP from the internal route when the publish result
  // carries it. Accepted: web on the click, MCP from the agent when the AI acts
  // on it (get_connection_urls, or create_post for the offered account).
  SECOND_NETWORK_OFFER_SHOWN: 'second_network_offer_shown',
  SECOND_NETWORK_OFFER_ACCEPTED: 'second_network_offer_accepted',

  // Ideas (`src/lib/ideas/`): notes for a post not yet bound to an account,
  // on the Ideas tab of Posts. Server-side, `surface` app|mcp.
  // `idea_created` with `has_links`/`has_media`; `idea_converted` with `posts`
  // (drafts made from it); `backlog_scheduled` when the
  // tab's "Schedule into free slots" ran, with `requested`, `scheduled`;
  // `drafts_moved_to_ideas` when drafts became ideas (web "Move to Ideas", MCP
  // `update_post(status="idea")`), with `requested`, `moved`.
  IDEA_CREATED: 'idea_created',
  IDEA_CONVERTED: 'idea_converted',
  BACKLOG_SCHEDULED: 'backlog_scheduled',
  DRAFTS_MOVED_TO_IDEAS: 'drafts_moved_to_ideas',

  // Marketing free tools
  TOOL_VIEWED: 'tool_viewed',
  TOOL_USED: 'tool_used',
  TOOL_RESULT_COPIED: 'tool_result_copied',
  TOOL_CTA_CLICKED: 'tool_cta_clicked',

  // Landing scroll reach. Fires once per page view when the pricing, open
  // source or FAQ section scrolls into view; `section` is the only property. Before v4 the
  // pricing section sat ~7,500px down, far below the fold.
  LANDING_SECTION_VIEWED: 'landing_section_viewed',
  // The original-data block (posts published through Antwork, last 30 days,
  // weekly bars) on the `/automate` leaf pages that carry it
  // (`src/lib/automate-data-block.ts`) came into view. Once per page view;
  // `page` is the path, locale prefix included.
  AUTOMATE_DATA_BLOCK_VIEWED: 'automate_data_block_viewed',
  // A marketing "start" button was clicked. `placement` says which one on the
  // page (`hero`, `final`, `nav`, `nav_mobile`; `hero_setup_prompt` and
  // `setup_page_prompt` are a copy of the setup prompt; `compare_inline` and
  // `compare_end` the compare pages' inline CTAs; `tool_result` the free
  // tools' block under the result, #3241; `blog_inline` and `blog_end` the
  // blog posts' inline CTAs, #3242, and since the type-driven post template
  // `blog_end` is the post's one end button, `blog_inline` is no longer sent,
  // and `blog_guide_rail` is a guide's sticky button; `blog_demo` and
  // `blog_demo_end` the scheduling demo's buttons, #3790, and `blog_ai_box`
  // the "Do this with your AI" box's button, #154), `signed_in` whether it read
  // "Go to app" instead. Added 2026-11-04 because the v5 hero's button had no
  // event and autocapture could not tell it from the final CTA's.
  START_CTA_CLICKED: 'start_cta_clicked',
  // The scheduling demo inside a data blog post (`<SchedulingDemo>`, #3790):
  // a chat asking for the post's recommended times next to a week filling
  // with them, and a signup button. `blog_demo_viewed` fires once per page
  // view per block when it scrolls into view, `blog_demo_clicked` on its
  // button. Both carry `slug`, `locale`, `platform` and `variant` (`full`,
  // the demo after the first table; `short`, the button at the end; or `box`,
  // the early `<AutomateBox>` that links the automate page). The click also
  // sends `start_cta_clicked` with placement `blog_demo`, `blog_demo_end` or
  // `blog_demo_box`, so it sits in the same start funnel as the other CTAs.
  BLOG_DEMO_VIEWED: 'blog_demo_viewed',
  BLOG_DEMO_CLICKED: 'blog_demo_clicked',
  // A product step in a blog post was clicked (#154), so clicks can be
  // counted per post and per position. `placement` is `ai_box_link` (a
  // client's `/automate` page in the "Do this with your AI" box after the
  // intro), `ai_box_start` (that box's start button), `product_link` (the
  // product pages above the related posts), `end` (the end button) or
  // `guide_rail` (a guide's sticky button). Carries `slug`, `locale`,
  // `platform` (`any` when the post names none) and `target`, the link's
  // path. Start buttons also send `start_cta_clicked`.
  BLOG_CTA_CLICKED: 'blog_cta_clicked',
  // A link to the public repository or the self-hosting guide was clicked.
  // `location` says which: `header`, `header_mobile`, `header_menu` (the
  // phone menu's row), `hero_repo`, `hero_self_host` (the line under the
  // hero's prompt), `footer_github`, `footer_self_host`,
  // `landing_repo_card`, `landing_code_link`, `landing_guide_link`,
  // `landing_copy_command`, `pricing_note`; `target` is `repo` or `guide`.
  GITHUB_LINK_CLICKED: 'github_link_clicked',
  TOOL_RELATED_TOOL_CLICKED: 'tool_related_tool_clicked',

  // Settings → Notifications. Emitted server-side by
  // /api/user/notification-preferences once PostHog accepted the change, so a
  // switch that failed to save is never counted. `setting` is `marketing`,
  // `publish_failed` or `connection_expiring`; `enabled` is the new value.
  NOTIFICATION_PREFERENCE_CHANGED: 'notification_preference_changed',

  // An MCP tool's deep link into the composer was honoured: the post named by
  // `postId` loaded and the control `focus` names (`media`, `settings`,
  // `schedule`) was opened. `platform` is the post's. These links replaced the
  // in-chat post card, so this is how often the AI hands a post over to the
  // web app, and for what.
  COMPOSE_DEEP_LINK_OPENED: 'compose_deep_link_opened',

  // Comments on published posts (2026-10-28: read and reply, no first
  // comments), emitted server-side by `src/lib/comments/service.ts` for every
  // surface; split on `surface`. `post_comments_viewed` is a successful read
  // (`comment_count`, `paged`, `cached`: served from `comment_cache` without
  // a billed read, `older_than_search_window`: an X post past recent search's
  // 7 days); `comment_replied` a reply the network accepted (`is_top_level`).
  // `comments_platform_refused` is the network saying no (`action`
  // list|reply, `kind` auth|not_found|rejected|rate_limited|credits|
  // unavailable; `credits` is Antwork's own X spend cap): a product outcome
  // to count, never an `$exception`.
  POST_COMMENTS_VIEWED: 'post_comments_viewed',
  COMMENT_REPLIED: 'comment_replied',
  /** A comment hidden or unhidden on the network (`hidden` says which). */
  COMMENT_HIDDEN_SET: 'comment_hidden_set',
  COMMENTS_PLATFORM_REFUSED: 'comments_platform_refused',
  /** Any comment read or reply Antwork turned away (coming soon, Free, unsupported, reconnect). */
  COMMENTS_REFUSED: 'comments_refused',
} as const

export type EventName = (typeof EVENTS)[keyof typeof EVENTS]
