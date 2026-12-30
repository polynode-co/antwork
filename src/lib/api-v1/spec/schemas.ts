import type { JsonSchema } from './types'

/**
 * Response bodies more than one endpoint returns, as OpenAPI components.
 *
 * Each mirrors a builder in `src/lib/api-v1/serialize.ts` field by field; a
 * field added there is added here in the same change. Plain data, no imports
 * of values: see `types.ts`.
 */

const isoDate = { type: ['string', 'null'], format: 'date-time' } as const

/** A YouTube upload's playlist or captions the publisher will skip (#3460), on a post and on a `post_result`. */
const youtubeExtrasProperties = {
  youtubeExtrasNote: {
    type: 'string',
    description:
      'YouTube posts whose `options.youtube` set a `playlist` or `captions` that this upload will go out without: adding them needs ' +
      'a YouTube permission Antwork’s access does not hold. The video still publishes; the note says where to add them by hand ' +
      'in YouTube Studio once it is live. Absent when nothing will be skipped, and on a published post.',
  },
  youtubeExtrasSkipped: {
    type: 'array',
    items: { enum: ['playlist', 'captions'] },
    description: 'With `youtubeExtrasNote`: what the upload will go out without.',
  },
} as const

export const schemas: { [name: string]: JsonSchema } = {
  Error: {
    type: 'object',
    required: ['error'],
    properties: {
      error: {
        type: 'object',
        required: ['type', 'code', 'message'],
        properties: {
          type: {
            type: 'string',
            enum: ['authentication_error', 'permission_error', 'invalid_request_error', 'rate_limit_error', 'api_error'],
          },
          code: { type: 'string', description: 'Stable identifier to branch on. See /docs/api/errors.' },
          message: { type: 'string', description: 'For a human reading a log; may change.' },
          param: { type: 'string', description: 'The offending field, when one can be named.' },
          doc_url: {
            type: 'string',
            format: 'uri',
            description: 'For codes a person can act on: the troubleshooting section that explains the fix, to show your user.',
          },
          tiktokChoices: { $ref: 'TikTokChoices' },
          problems: {
            type: 'array',
            items: { type: 'object', properties: { field: { type: 'string' }, code: { type: 'string' }, message: { type: 'string' } } },
            description: '`tiktok_choices_needed` after settings were sent: what was wrong with each.',
          },
          settingsUrl: { type: 'string', description: '`tiktok_choices_needed`: the post in the composer with its settings open.' },
          earliestScheduledFor: {
            type: 'string',
            format: 'date-time',
            description: '`youtube_upload_limit`: the earliest time to schedule the post for, 24 hours after it met the channel\'s daily upload limit.',
          },
        },
      },
    },
  },
  Post: {
    type: 'object',
    required: ['object', 'id', 'workspaceId', 'status', 'text', 'mediaUrls'],
    properties: {
      object: { const: 'post' },
      id: { type: 'string' },
      workspaceId: { type: 'string' },
      accountId: { type: ['string', 'null'] },
      platform: { type: ['string', 'null'] },
      campaignId: { type: ['string', 'null'] },
      goal: { type: ['string', 'null'], description: 'The goal the post is tagged with (Educate, Promote, …).' },
      status: {
        type: 'string',
        enum: ['draft', 'scheduled', 'published', 'failed', 'pending_approval', 'waiting_in_app'],
        description:
          '`pending_approval`: the workspace requires approval and a person has not approved it yet. It is not queued; it goes out once approved in the Antwork app. ' +
          '`waiting_in_app`: a TikTok video sent with `tiktokSettings: {sendToApp: true}` is in the creator\'s TikTok app, not posted; they finish and post it there. Never counted as published.',
      },
      text: { type: 'string' },
      mediaUrls: { type: 'array', items: { type: 'string' } },
      userTags: {
        type: 'array',
        items: { $ref: 'PostUserTag' },
        description: 'Tagged accounts and companies, each with its page as `url` when one can be built.',
      },
      scheduledFor: isoDate,
      publishedAt: isoDate,
      publishedUrl: { type: ['string', 'null'] },
      platformPostId: { type: ['string', 'null'] },
      processing: {
        type: 'boolean',
        description:
          'True on a published TikTok video that TikTok is still processing or reviewing: `publishedUrl` is null and ' +
          '`platformPostId` is TikTok\'s publish id until TikTok makes the video public, after which both are filled in. Not failed.',
      },
      error: {
        type: ['object', 'null'],
        properties: {
          message: { type: 'string' },
          advice: { type: ['string', 'null'] },
          waitingUntil: {
            type: 'string',
            format: 'date-time',
            description:
              "Present when the post is not failed but held: waiting for YouTube's daily upload allowance to reset, or refused for LinkedIn's daily share limit and sent again once, 24 hours later. Antwork sends it on its own within an hour after this time, and there is nothing to do; rescheduling, editing or deleting it still works.",
          },
        },
      },
      approval: {
        oneOf: [{ $ref: 'PostApproval' }, { type: 'null' }],
        description: 'Null unless the workspace requires approval and the post was sent for it.',
      },
      createdAt: isoDate,
      updatedAt: isoDate,
    },
  },
  PostUserTag: {
    type: 'object',
    required: ['username'],
    properties: {
      username: { type: 'string', description: 'The handle, or for LinkedIn the exact name it links.' },
      handle: { type: 'string', description: 'A LinkedIn or Facebook vanity name.' },
      platformId: { type: 'string', description: 'The platform id, e.g. a LinkedIn URN.' },
      platform: { type: 'string' },
      type: { type: 'string', enum: ['mention', 'photo_tag'] },
      url: {
        type: 'string',
        description: "The tagged account's or company's page. Absent when none can be built (a LinkedIn person known only by URN, Discord, Slack, Google Business Profile).",
      },
    },
  },
  PostApproval: {
    type: 'object',
    required: ['state'],
    properties: {
      state: {
        type: 'string',
        enum: ['pending', 'approved', 'changes_requested'],
        description: '`changes_requested`: the reviewer sent it back as a draft; change it as `note` asks and send it again.',
      },
      note: { type: 'string', description: 'With `changes_requested`: what the reviewer asked to change.' },
      decidedBy: { type: 'string', description: "The client link's name for a decision made through it, `admin` for one in the Antwork app." },
      decidedAt: isoDate,
      requestedFor: { type: 'string', description: '`pending` only: the time the held send asked for (ISO 8601), or `now`.' },
    },
  },
  PostDetail: {
    allOf: [
      { $ref: 'Post' },
      {
        type: 'object',
        required: ['readiness', 'editUrl', 'settingsUrl'],
        properties: {
          readiness: {
            oneOf: [{ $ref: 'PostReadiness' }, { type: 'null' }],
            description: 'What it still needs before it can publish. Null once published.',
          },
          editUrl: { type: ['string', 'null'], description: 'The post in the Antwork web composer.' },
          settingsUrl: { type: ['string', 'null'], description: 'The same, with its platform settings open.' },
          previewUrl: {
            type: 'string',
            description:
              'Published posts: a small JPEG of the post’s first library file (a frame of a video) on `api.antwork.io`, which opens without a key for 24 hours. Absent before publishing and for a post with no file.',
          },
          durationSeconds: {
            type: 'integer',
            description: 'Published posts: that file’s length in seconds, when it is a video whose length the library measured.',
          },
          ...youtubeExtrasProperties,
        },
      },
    ],
  },
  PostList: {
    type: 'object',
    required: ['object', 'posts', 'nextCursor'],
    properties: {
      object: { const: 'list' },
      posts: { type: 'array', items: { $ref: 'Post' } },
      nextCursor: { type: ['string', 'null'], description: 'Pass as `cursor` for the next page; null on the last.' },
    },
  },
  PostAttention: {
    type: 'object',
    description:
      'With `attention=true`: what needs a person, as MCP list_posts(attention=true) and the web Home\'s "Needs you". Each bucket lists up to `limit` posts (default 5); `attentionCounts` has the totals. Rows are compact: GET /posts/{id} has the rest.',
    required: ['object', 'workspaceId', 'attentionCounts', 'failed', 'willFail', 'xTooLong', 'firstCommentSkipped', 'pendingApproval', 'drafts', 'upcoming'],
    properties: {
      object: { const: 'post_attention' },
      workspaceId: { type: 'string' },
      attentionCounts: {
        type: 'object',
        properties: {
          failed: { type: 'integer' },
          willFail: { type: 'integer' },
          xTooLong: { type: 'integer', description: 'Counted over the first 50 scheduled posts on the accounts concerned.' },
          firstCommentSkipped: { type: 'integer', description: 'Counted over the first 50 scheduled posts on the accounts concerned.' },
          pendingApproval: { type: 'integer' },
          drafts: { type: 'integer' },
          upcoming: { type: 'integer' },
        },
      },
      failed: {
        type: 'array',
        description: 'Failed in the last three days, newest first.',
        items: { $ref: 'AttentionItem' },
      },
      willFail: {
        type: 'array',
        description:
          'Scheduled on an account that needs reconnecting, soonest first: each fails at its time unless the account is reconnected first.',
        items: { $ref: 'AttentionItem' },
      },
      xTooLong: {
        type: 'array',
        description:
          'Scheduled X posts over 280 characters on an account X now holds to 280 (it refused a long post from it), soonest first: each fails at its time unless trimmed to 280 or split into a thread first.',
        items: { $ref: 'AttentionItem' },
      },
      firstCommentSkipped: {
        type: 'array',
        description:
          'Scheduled with a first comment on an account connected before Antwork asked for permission to comment, soonest first: the post goes out, but the network will refuse the comment unless the account is reconnected first (`reconnectUrl`). Empty while the owner is on Free.',
        items: { $ref: 'AttentionItem' },
      },
      pendingApproval: { type: 'array', description: 'Waiting for a person to approve, last sent first.', items: { $ref: 'AttentionItem' } },
      drafts: { type: 'array', description: 'Every draft, last edited first.', items: { $ref: 'AttentionItem' } },
      upcoming: { type: 'array', description: 'Scheduled from now on, soonest first.', items: { $ref: 'AttentionItem' } },
    },
  },
  AttentionItem: {
    type: 'object',
    required: ['id', 'accountId', 'platform', 'status', 'time', 'text'],
    properties: {
      id: { type: 'string' },
      accountId: { type: ['string', 'null'] },
      platform: { type: 'string' },
      status: { type: 'string' },
      time: { type: ['string', 'null'], description: 'When it failed (`failed`), or its scheduled or proposed time.' },
      text: { type: 'string', description: 'The first 80 characters.' },
      advice: { type: 'string', description: '`failed`: what the platform error means and what to do.' },
      autoRetrying: { type: 'boolean', description: '`failed`: Antwork is already sending it again on its own (a failure on our side, or a post held for a send at `waitingUntil`).' },
      waitingUntil: {
        type: 'string',
        format: 'date-time',
        description: "`failed`: not failed but held: waiting for YouTube's daily upload allowance to reset, or refused for LinkedIn's daily share limit and sent again once, 24 hours later. Antwork sends it on its own within an hour after this time.",
      },
      stale: { type: 'boolean', description: '`drafts`: created at least 7 days ago, or its proposed time has passed.' },
      mediaRequired: { type: 'boolean', description: '`drafts`: the platform refuses it without media, and it has none.' },
      accountName: { type: ['string', 'null'], description: '`willFail` and `firstCommentSkipped`: the account that needs reconnecting. `xTooLong`: the X account held to 280.' },
      characterCount: { type: 'integer', description: '`xTooLong`: the post\'s length as X counts it.' },
      characterLimit: { type: 'integer', description: '`xTooLong`: the limit X holds the account to, 280.' },
      reconnectUrl: { type: 'string', description: '`firstCommentSkipped`: where to reconnect the account.' },
    },
  },
  PostEntry: {
    type: 'object',
    required: ['accountId'],
    properties: {
      accountId: { type: 'string', description: 'An account id from GET /accounts. Named twice, two variants.' },
      text: { type: 'string' },
      goal: { type: 'string', description: 'A goal to tag the post with, e.g. Educate, Engage, Promote, Entertain.' },
      hashtags: { type: 'array', items: { type: 'string' }, description: 'Added to the text where the platform publishes them. Threads takes none in the text: a single one becomes the post\'s topic (`options.threads.topicTag`), several are not kept.' },
      userTags: {
        type: 'array',
        items: { type: 'object' },
        description: 'LinkedIn company Pages (`{company}`) or Instagram people (`{type: "photo_tag", username, x, y}`).',
      },
      media: { type: 'array', items: { type: 'string' }, description: "Files in this workspace's media library: media ids or URLs." },
      options: {
        type: 'object',
        description:
          "This post's platform settings, unkeyed (`{privacyStatus: 'unlisted'}`, Pinterest `{boardId}`, Slack `{channel}`: a channel id or #name from the account's `slackChannels`). For a TikTok post, the user's choices in the `TikTokSettings` shape.",
      },
    },
  },
  PostReadiness: {
    type: 'object',
    required: ['characterCount', 'characterLimit', 'overLimit', 'mediaRequired', 'settingsRequired', 'publishBlocker'],
    properties: {
      characterCount: { type: 'integer' },
      characterLimit: { type: ['integer', 'null'] },
      overLimit: { type: 'boolean' },
      mediaRequired: { type: 'boolean' },
      settingsRequired: { type: 'boolean', description: 'A setting only the account owner picks (TikTok audience) is unset.' },
      publishBlocker: { type: ['string', 'null'], description: 'The rejection reason a publish would get now, or null.' },
    },
  },
  PostResult: {
    type: 'object',
    required: ['object', 'id', 'accountId', 'platform', 'status', 'reason', 'message', 'readiness', 'editUrl', 'settingsUrl'],
    properties: {
      object: { const: 'post_result' },
      id: { type: ['string', 'null'], description: 'Null when the target was rejected before anything was written.' },
      accountId: { type: ['string', 'null'] },
      platform: { type: ['string', 'null'] },
      status: { type: 'string', enum: ['accepted', 'rejected', 'failed'] },
      reason: { type: ['string', 'null'], description: 'A rejection reason from /docs/api/errors.' },
      message: { type: ['string', 'null'] },
      readiness: {
        oneOf: [{ $ref: 'PostReadiness' }, { type: 'null' }],
        description: 'What the post still needs before it can publish. Null when nothing was written.',
      },
      editUrl: { type: ['string', 'null'], description: 'The post in the Antwork composer.' },
      settingsUrl: { type: ['string', 'null'], description: 'The post in the composer with its settings open.' },
      retried: { type: 'boolean', description: 'A publish of several posts or a campaign: a failed post was requeued (its retry).' },
      scheduledFor: { type: 'string', format: 'date-time', description: 'POST /posts/schedule, accepted posts: the time the post was scheduled for (with `next_slot`, the slot found).' },
      slot: { type: 'object', description: 'POST /posts/schedule with `next_slot`: the posting slot the time came from.' },
      dependsOn: {
        type: 'array',
        items: { type: 'string' },
        description: '`batch_conflict`: the posts of the same call this one would sit too close to, which stay at their old time.',
      },
      pendingApproval: {
        type: 'boolean',
        description: 'Accepted for approval, not for publishing: the workspace requires approval, so the post is `pending_approval` and goes out once a person approves it in the Antwork app.',
      },
      similarRecent: {
        type: 'array',
        description:
          'Near-duplicates of this post on the same account from the last 30 days (shared distinct words, Jaccard ≥ 0.6), most similar first, at most 3. A hint, never a refusal.',
        items: {
          type: 'object',
          properties: {
            postId: { type: 'string' },
            status: { type: 'string' },
            at: { type: ['string', 'null'] },
            similarity: { type: 'number' },
            excerpt: { type: 'string' },
          },
        },
      },
      tiktokChoices: { $ref: 'TikTokChoices' },
      problems: { type: 'array', items: { type: 'object' }, description: 'With `tiktok_choices_needed` after settings were sent.' },
      firstCommentNote: {
        type: 'string',
        description:
          'Set when the post has `options.<platform>.firstComment` that will not post. The workspace owner is on Free (with `upgradeUrl`): ' +
          'the setting is kept, but the first comment is a paid-plan feature, so the post publishes without it until the owner upgrades. ' +
          'Or the account was connected before Antwork asked the network for permission to comment (with `reconnectUrl`): the post ' +
          'publishes, and the network refuses the comment until the account is reconnected. ' +
          'Or, with neither link, Antwork cannot comment on that network for the account yet: the post publishes without it.',
      },
      upgradeUrl: { type: 'string', description: 'With a Free `firstCommentNote`: the plan page.' },
      reconnectUrl: { type: 'string', description: 'With a permission `firstCommentNote`: the Connections page, where the account is reconnected.' },
      ...youtubeExtrasProperties,
      tagChecks: {
        type: 'array',
        description:
          'Instagram posts with `photo_tag` userTags: each handle looked up on Instagram. `found` carries the profile; ' +
          '`unchecked` means Instagram would not say (personal and age-gated accounts cannot be looked up), not that the handle is wrong.',
        items: {
          type: 'object',
          required: ['username', 'status'],
          properties: {
            username: { type: 'string' },
            status: { type: 'string', enum: ['found', 'unchecked'] },
            name: { type: ['string', 'null'] },
            pictureUrl: { type: ['string', 'null'] },
          },
        },
      },
    },
  },
  TikTokChoices: {
    type: 'object',
    description:
      'With `tiktok_choices_needed`: what to put in front of the user before a TikTok post goes. Build the UI from it; never pick for the user.',
    properties: {
      creator: { type: 'object', properties: { nickname: { type: ['string', 'null'] }, avatarUrl: { type: ['string', 'null'] } } },
      privacyLevel: {
        type: 'object',
        description: 'No default: `default` is always null.',
        properties: {
          default: { type: 'null' },
          options: { type: 'array', items: { type: 'object', properties: { value: { type: 'string' }, label: { type: 'string' } } } },
          notWithBrandedContent: { type: 'array', items: { type: 'string' } },
        },
      },
      interactions: {
        type: 'array',
        items: {
          type: 'object',
          properties: { key: { type: 'string' }, label: { type: 'string' }, default: { const: false }, disabledByCreator: { type: 'boolean' } },
        },
      },
      commercialContent: { type: 'object', description: 'Off by default; once on, at least one of `yourBrand` / `brandedContent`, each with the label TikTok shows.' },
      aiGenerated: { type: 'object' },
      maxVideoPostDurationSec: { type: ['integer', 'null'] },
      videoDurationSec: { type: 'number' },
      declaration: {
        type: 'object',
        description: 'Shown, with its links, and agreed to before `userConsented: true` is sent.',
        properties: {
          text: { type: 'string' },
          textWithBrandedContent: { type: 'string' },
          links: { type: 'object', additionalProperties: { type: 'string' } },
          requiresConsent: { const: true },
        },
      },
      preview: { type: 'object', properties: { text: { type: 'string' }, mediaUrls: { type: 'array', items: { type: 'string' } } } },
      lastUsed: {
        type: 'object',
        description: 'The account\'s last answers that still apply, when it has some: ask the user once, then send `{useLast: true, userConsented: true}`.',
        properties: { settings: { type: 'object' }, summary: { type: 'string' } },
      },
      nextStep: { type: 'string' },
    },
  },
  PostBatch: {
    type: 'object',
    required: ['object', 'campaignId', 'posts'],
    properties: {
      object: { const: 'post_batch' },
      campaignId: { type: ['string', 'null'] },
      posts: { type: 'array', items: { $ref: 'PostResult' } },
    },
  },
  PostUpdate: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: {
      text: { type: 'string', description: 'The new text. Hashtags already in it stay.' },
      hashtags: { type: 'array', items: { type: 'string' }, description: 'Added to the text where the platform publishes them (YouTube keeps them as tags; on Threads a single one becomes `options.threads.topicTag`, several are not kept).' },
      goal: { type: 'string', description: 'A goal to tag the post with, e.g. Educate, Engage, Promote, Entertain.' },
      accountId: { type: 'string', description: 'Move the post to this account; its platform follows.' },
      options: {
        type: ['object', 'null'],
        description: "Platform settings to set, unkeyed (`{privacyStatus: 'unlisted'}`, Pinterest `{boardId}`, Slack `{channel}`: an id or #name). A key given `null` is removed; `null` removes them all.",
      },
      newBoardName: { type: 'string', description: 'Pinterest: create a board with this name on the account and pin to it.' },
      scheduledFor: { type: 'string', format: 'date-time', description: 'A scheduled post moves to this time; a draft only keeps it as a proposal.' },
      status: { const: 'draft', description: 'Move a scheduled post back to draft (its queued publish is cancelled).' },
    },
  },
  PostMedia: {
    type: 'object',
    required: ['media'],
    properties: {
      media: { type: 'array', maxItems: 20, items: { type: 'string' }, description: "Media ids or URLs from this workspace's library, in order. `[]` clears them." },
    },
  },
  PostSent: {
    allOf: [
      { $ref: 'PostDetail' },
      {
        type: 'object',
        required: ['retried'],
        properties: {
          retried: { type: 'boolean', description: 'The post had failed and was requeued (a retry) rather than sent fresh.' },
        },
      },
    ],
  },
  PostUnscheduled: {
    allOf: [
      { $ref: 'PostDetail' },
      {
        type: 'object',
        required: ['unscheduled'],
        properties: {
          unscheduled: { type: 'boolean', description: 'False when the post was not scheduled: nothing changed.' },
        },
      },
    ],
  },
  ScheduleBody: {
    type: 'object',
    required: ['scheduledFor'],
    properties: {
      scheduledFor: { type: 'string', description: 'When to publish: an ISO 8601 date-time in the future (Free: at most 30 days ahead; paid plans: any time), or `"next_slot"` for the account’s next free posting slot (`posting.slots`; the answer names it in `slot`).' },
      tiktokSettings: { $ref: 'TikTokSettings' },
    },
  },
  PublishBody: {
    type: 'object',
    properties: {
      tiktokSettings: { $ref: 'TikTokSettings' },
    },
  },
  PostsByIds: {
    type: 'object',
    description: 'GET /posts?ids=: the posts found, in the order asked, each as GET /posts/{postId} answers it.',
    required: ['object', 'posts', 'nextCursor', 'notFound'],
    properties: {
      object: { const: 'list' },
      posts: { type: 'array', items: { $ref: 'PostDetail' } },
      nextCursor: { type: 'null', description: 'Always null: `ids` is not paged.' },
      notFound: { type: 'array', items: { type: 'string' }, description: 'The ids asked for that are not posts on this account.' },
    },
  },
  PostIdsBody: {
    type: 'object',
    required: ['postIds'],
    additionalProperties: false,
    properties: {
      postIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 50, description: 'Post ids. A repeated id counts once.' },
    },
  },
  SchedulePostsBody: {
    type: 'object',
    description: 'Either `postIds` with `scheduledFor`, or `schedules`. Not both.',
    properties: {
      postIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 25, description: 'Posts to schedule at the one `scheduledFor`. A repeated id counts once.' },
      scheduledFor: {
        type: 'string',
        description:
          'When to publish: an ISO 8601 date-time in the future (Free: at most 30 days ahead; paid plans: any time), or `"next_slot"` for each post\'s next free posting slot. Required with `postIds`; with `schedules`, the time of an entry that gives none.',
      },
      schedules: {
        type: 'array',
        minItems: 1,
        maxItems: 25,
        description: 'One entry per post, each with its own time. A post may have one entry.',
        items: {
          type: 'object',
          required: ['postId'],
          additionalProperties: false,
          properties: {
            postId: { type: 'string' },
            scheduledFor: { type: 'string', description: 'An ISO 8601 date-time in the future, or `"next_slot"`.' },
            tiktokSettings: { $ref: 'TikTokSettings' },
          },
        },
      },
      tiktokSettings: {
        oneOf: [
          { type: 'object', additionalProperties: { $ref: 'TikTokSettings' }, description: 'Each TikTok post\'s settings, keyed by post id.' },
          { $ref: 'TikTokSettings' },
        ],
        description:
          'For the TikTok posts without settings on their own entry: keyed by post id, or one answer when they are on one TikTok account (each still checked against its creator\'s options).',
      },
    },
  },
  PublishPostsBody: {
    type: 'object',
    required: ['postIds'],
    properties: {
      postIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 10, description: 'Post ids. A repeated id counts once.' },
      tiktokSettings: {
        oneOf: [
          { type: 'object', additionalProperties: { $ref: 'TikTokSettings' }, description: 'Each TikTok post\'s settings, keyed by post id.' },
          { $ref: 'TikTokSettings' },
        ],
        description:
          'Keyed by post id, or one answer for every TikTok post in the call when they are on one TikTok account (each still checked against its creator\'s options).',
      },
    },
  },
  DeletePostsBody: {
    type: 'object',
    required: ['postIds'],
    properties: {
      postIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 50, description: 'Post ids. A repeated id counts once.' },
      deleteFromPlatform: {
        type: 'boolean',
        default: false,
        description: 'Also remove the live posts from their networks. Irreversible, and for every post in the call.',
      },
    },
  },
  PostError: {
    type: 'object',
    description: 'One post of a batch that could not be acted on: the error a one-post call would have answered with.',
    required: ['object', 'id', 'error'],
    properties: {
      object: { const: 'post_error' },
      id: { type: ['string', 'null'], description: 'The post id as it was sent.' },
      error: {
        type: 'object',
        required: ['type', 'code', 'message'],
        properties: {
          type: { type: 'string' },
          code: { type: 'string', description: 'An error code from /docs/api/errors.' },
          message: { type: 'string' },
          param: { type: 'string' },
        },
      },
      post: {
        $ref: 'PostDetail',
        description: 'PATCH /posts: the post as it now stands, when the edit was saved and only its new time was refused.',
      },
      dependsOn: {
        type: 'array',
        items: { type: 'string' },
        description: '`batch_conflict`: the posts of the same call this one would sit too close to, which stay at their old time.',
      },
    },
  },
  UpdatePostsBody: {
    type: 'object',
    required: ['updates'],
    additionalProperties: false,
    properties: {
      updates: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        description: 'One entry per post: its id and the fields to change on it. A post may have one entry.',
        items: {
          type: 'object',
          required: ['postId'],
          description:
            'The post, and the fields of `PostUpdate` to change on it: `text`, `hashtags`, `goal`, `accountId`, `options`, `newBoardName`, `scheduledFor`, `status`. At least one.',
          properties: {
            postId: { type: 'string' },
            text: { type: 'string' },
            hashtags: { type: 'array', items: { type: 'string' } },
            goal: { type: 'string' },
            accountId: { type: 'string' },
            options: { type: ['object', 'null'] },
            newBoardName: { type: 'string' },
            scheduledFor: { type: 'string', format: 'date-time' },
            status: { const: 'draft' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  PostUpdateBatch: {
    type: 'object',
    required: ['object', 'updatedCount', 'failedCount', 'posts'],
    properties: {
      object: { const: 'post_update_batch' },
      updatedCount: { type: 'integer' },
      failedCount: { type: 'integer', description: 'Rows that are a `post_error`.' },
      posts: { type: 'array', items: { oneOf: [{ $ref: 'PostDetail' }, { $ref: 'PostError' }] }, description: 'One row per entry, in the order given.' },
    },
  },
  PostsMediaBody: {
    type: 'object',
    required: ['updates'],
    additionalProperties: false,
    properties: {
      updates: {
        type: 'array',
        minItems: 1,
        maxItems: 25,
        description: 'One entry per post: its id and the media it should carry. A post may have one entry.',
        items: {
          type: 'object',
          required: ['postId', 'media'],
          properties: {
            postId: { type: 'string' },
            media: { type: 'array', maxItems: 20, items: { type: 'string' }, description: "Media ids or URLs from this workspace's library, in order. `[]` clears them." },
          },
          additionalProperties: false,
        },
      },
    },
  },
  PostMediaBatch: {
    type: 'object',
    required: ['object', 'updatedCount', 'failedCount', 'posts'],
    properties: {
      object: { const: 'post_media_batch' },
      updatedCount: { type: 'integer' },
      failedCount: { type: 'integer', description: 'Rows that are a `post_error`.' },
      posts: {
        type: 'array',
        items: { oneOf: [{ $ref: 'PostDetail' }, { $ref: 'PostError' }] },
        description: 'One row per entry, in the order given. On Instagram a post may also carry `originalityWarning`, as PUT /posts/{postId}/media answers it.',
      },
    },
  },
  PostUnscheduleBatch: {
    type: 'object',
    required: ['object', 'unscheduledCount', 'failedCount', 'posts'],
    properties: {
      object: { const: 'post_unschedule_batch' },
      unscheduledCount: { type: 'integer', description: 'Posts that left the queue. One that was not scheduled is answered and not counted.' },
      failedCount: { type: 'integer', description: 'Rows that are a `post_error`.' },
      posts: { type: 'array', items: { oneOf: [{ $ref: 'PostUnscheduled' }, { $ref: 'PostError' }] }, description: 'One row per post, in the order asked.' },
    },
  },
  PostDeleteBatch: {
    type: 'object',
    required: ['object', 'deletedCount', 'failedCount', 'posts'],
    properties: {
      object: { const: 'post_delete_batch' },
      deletedCount: { type: 'integer' },
      failedCount: { type: 'integer', description: 'Rows that are a `post_error`.' },
      posts: { type: 'array', items: { oneOf: [{ $ref: 'PostDeleted' }, { $ref: 'PostError' }] }, description: 'One row per post, in the order asked.' },
    },
  },
  CampaignPublishBody: {
    type: 'object',
    properties: {
      tiktokSettings: {
        oneOf: [
          { type: 'object', additionalProperties: { $ref: 'TikTokSettings' }, description: 'Each TikTok post\'s settings, keyed by post id.' },
          { $ref: 'TikTokSettings' },
        ],
        description:
          'Keyed by post id, or one answer for every TikTok post in the campaign when they are on one TikTok account (each still checked against its creator\'s options).',
      },
    },
  },
  CampaignScheduleBody: {
    type: 'object',
    required: ['scheduledFor'],
    properties: {
      scheduledFor: { type: 'string', format: 'date-time', description: 'When to publish: in the future (Free: at most 30 days ahead; paid plans: any time).' },
      tiktokSettings: {
        oneOf: [
          { type: 'object', additionalProperties: { $ref: 'TikTokSettings' }, description: 'Each TikTok post\'s settings, keyed by post id.' },
          { $ref: 'TikTokSettings' },
        ],
        description:
          'Keyed by post id, or one answer for every TikTok post in the campaign when they are on one TikTok account (each still checked against its creator\'s options).',
      },
    },
  },
  TikTokSettings: {
    oneOf: [{ $ref: 'TikTokAnswers' }, { $ref: 'TikTokUseLast' }, { $ref: 'TikTokSendToApp' }],
    description:
      'The user\'s choices for one TikTok post: each answer, `useLast` once they said yes to the `lastUsed` settings offered, ' +
      'or `sendToApp` to finish the post in the TikTok app.',
  },
  TikTokSendToApp: {
    type: 'object',
    description:
      'Send the video to the creator\'s TikTok app instead of posting it (TikTok\'s "upload to inbox" flow), for them to add a ' +
      'sound and the caption and post it there. No other choice is asked: the creator makes them in the app. TikTok does not ' +
      'take a caption with it. The post ends `waiting_in_app`, never `published`. TikTok holds at most 5 videos waiting in a ' +
      'creator\'s app in any 24 hours.',
    required: ['sendToApp'],
    additionalProperties: false,
    properties: {
      sendToApp: { const: true },
      userConsented: { const: true },
    },
  },
  TikTokUseLast: {
    type: 'object',
    description:
      'The account\'s last answers (`tiktokChoices.lastUsed`), re-checked against the creator\'s live options. ' +
      'Send only after the user said yes to them for this post; nothing stored applies without it.',
    required: ['useLast', 'userConsented'],
    additionalProperties: false,
    properties: {
      useLast: { const: true },
      userConsented: { const: true, description: 'The user agreed to their usual settings and the declaration for this post.' },
    },
  },
  TikTokAnswers: {
    type: 'object',
    description:
      'The user\'s own choices for one TikTok post, asked from the `tiktokChoices` of a `tiktok_choices_needed` refusal. ' +
      'Checked against the creator\'s live options; never chosen for the user.',
    required: ['privacyLevel', 'allowComment', 'commercialContent', 'userConsented'],
    properties: {
      privacyLevel: { type: 'string', description: 'One of `tiktokChoices.privacyLevel.options`. No default.' },
      allowComment: { type: 'boolean' },
      allowDuet: { type: 'boolean', description: 'Required for a video.' },
      allowStitch: { type: 'boolean', description: 'Required for a video.' },
      commercialContent: {
        type: 'object',
        required: ['enabled'],
        properties: {
          enabled: { type: 'boolean' },
          yourBrand: { type: 'boolean', description: 'Labelled "Promotional content".' },
          brandedContent: { type: 'boolean', description: 'Labelled "Paid partnership". Not with `SELF_ONLY`.' },
        },
      },
      aiGenerated: { type: 'boolean' },
      userConsented: { const: true, description: 'The user agreed to the declaration in `tiktokChoices.declaration`.' },
    },
  },
  PostDeleted: {
    type: 'object',
    required: ['object', 'id', 'softDeleted'],
    properties: {
      object: { const: 'post_deleted' },
      id: { type: 'string' },
      softDeleted: { type: 'boolean' },
      platformDeletionQueuedFor: { type: 'array', items: { type: 'string' } },
      platformDeletionUnsupported: { type: 'array', items: { type: 'string' } },
    },
  },
  Comment: {
    type: 'object',
    required: ['id', 'parentId', 'author', 'text', 'createdAt', 'canReply'],
    description: 'A comment on a published post, as the network returned it (`src/lib/comments/types.ts`). Nothing is stored.',
    properties: {
      id: { type: 'string', description: "The network's id; pass it back as `commentId` to reply." },
      parentId: { type: ['string', 'null'], description: 'The comment this one answers; null for a comment on the post.' },
      author: {
        type: 'object',
        required: ['name', 'handle', 'avatarUrl'],
        properties: {
          name: { type: 'string', description: 'Empty where the network does not share it (LinkedIn members).' },
          handle: { type: ['string', 'null'] },
          avatarUrl: { type: ['string', 'null'] },
        },
      },
      text: { type: 'string' },
      createdAt: isoDate,
      likeCount: { type: 'integer' },
      replies: { type: 'array', items: { $ref: 'Comment' }, description: 'One level: deeper replies are flattened under their top-level comment.' },
      canReply: { type: 'boolean' },
      url: { type: ['string', 'null'] },
      mention: { type: 'string', description: 'Mastodon: start a reply with this for the author to be notified.' },
      isOwn: { type: 'boolean', description: 'Written by the connected account itself.' },
      hidden: { type: 'boolean', description: 'Hidden by the account: still on the network, seen only by its author and the account. Present where moderation is available.' },
      canHide: { type: 'boolean', description: 'PATCH /posts/{postId}/comments can hide or unhide this one. Present where moderation is available.' },
    },
  },
  PostCommentsBatch: {
    type: 'object',
    required: ['object', 'readCount', 'failedCount', 'posts'],
    properties: {
      object: { const: 'post_comments_batch' },
      readCount: { type: 'integer' },
      failedCount: { type: 'integer', description: 'Rows that are a `post_error`.' },
      posts: { type: 'array', items: { oneOf: [{ $ref: 'CommentList' }, { $ref: 'PostError' }] }, description: 'One row per post, in the order asked.' },
    },
  },
  CommentList: {
    type: 'object',
    required: ['postId', 'platform', 'accountId', 'comments', 'nextCursor', 'reply'],
    properties: {
      postId: { type: 'string' },
      platform: { type: 'string' },
      accountId: { type: 'string' },
      comments: { type: 'array', items: { $ref: 'Comment' }, description: 'Newest first; replies oldest first.' },
      nextCursor: { type: ['string', 'null'], description: 'Pass as `cursor` for the next page. Null on networks that answer with the whole thread.' },
      reply: {
        type: 'object',
        required: ['allowed', 'topLevel'],
        properties: {
          allowed: { type: 'boolean' },
          topLevel: { type: 'boolean', description: 'A reply to the post itself (no `commentId`) is allowed.' },
          reason: { type: 'string', description: 'Why replies are not allowed, as a stable code.' },
          message: { type: 'string' },
        },
      },
      moderation: {
        type: 'object',
        required: ['allowed'],
        description: 'Whether comments here can be hidden and unhidden (PATCH /posts/{postId}/comments); each comment\'s `canHide` says which.',
        properties: { allowed: { type: 'boolean' } },
      },
      olderThanSearchWindow: {
        type: 'boolean',
        description: 'X: the post is older than the 7 days recent search reaches, so earlier replies are missing from `comments`. Present only when true.',
      },
      note: { type: 'string', description: 'Why the list may be incomplete, in plain English. Present with `olderThanSearchWindow`.' },
      cachedAt: { ...isoDate, description: 'X: served from the 10-minute cache; when it was read from the network.' },
    },
  },
  CommentReplyBody: {
    type: 'object',
    required: ['text'],
    properties: {
      text: { type: 'string', description: "The reply, held to the network's character limit." },
      commentId: { type: 'string', description: 'The comment to answer. Omit to reply to the post itself.' },
    },
  },
  CommentReplied: {
    type: 'object',
    required: ['postId', 'platform', 'comment'],
    properties: {
      postId: { type: 'string' },
      platform: { type: 'string' },
      comment: { $ref: 'Comment' },
    },
  },
  CommentHiddenBody: {
    type: 'object',
    required: ['commentId', 'hidden'],
    properties: {
      commentId: { type: 'string', description: 'The comment to hide or unhide.' },
      hidden: { type: 'boolean', description: 'true hides it, false shows it again.' },
    },
  },
  CommentHiddenSet: {
    type: 'object',
    required: ['postId', 'platform', 'commentId', 'hidden'],
    properties: {
      postId: { type: 'string' },
      platform: { type: 'string' },
      commentId: { type: 'string' },
      hidden: { type: 'boolean' },
    },
  },
  AccountPostCommentList: {
    type: 'object',
    description: "GET /accounts/{accountId}/comments: `CommentList` for one of the account's own posts, by its network id. No moderation: hiding is for posts published through Antwork.",
    required: ['accountId', 'platformPostId', 'platform', 'comments', 'nextCursor', 'reply'],
    properties: {
      accountId: { type: 'string' },
      platformPostId: { type: 'string', description: "The network's id for the post (a permalink sent in its place resolves to it)." },
      platform: { type: 'string' },
      comments: { type: 'array', items: { $ref: 'Comment' }, description: 'Newest first; replies oldest first.' },
      nextCursor: { type: ['string', 'null'], description: 'Pass as `cursor` for the next page. Null on networks that answer with the whole thread.' },
      reply: {
        type: 'object',
        required: ['allowed', 'topLevel'],
        properties: {
          allowed: { type: 'boolean' },
          topLevel: { type: 'boolean', description: 'A reply to the post itself (no `commentId`) is allowed.' },
          reason: { type: 'string', description: 'Why replies are not allowed, as a stable code.' },
          message: { type: 'string' },
        },
      },
      olderThanSearchWindow: {
        type: 'boolean',
        description: 'X: the post is older than the 7 days recent search reaches, so earlier replies are missing from `comments`. Present only when true.',
      },
      note: { type: 'string', description: 'Why the list may be incomplete, in plain English. Present with `olderThanSearchWindow`.' },
      cachedAt: { ...isoDate, description: 'X: served from the 10-minute cache; when it was read from the network.' },
    },
  },
  AccountCommentReplyBody: {
    type: 'object',
    required: ['platformPostId', 'text'],
    properties: {
      platformPostId: { type: 'string', description: 'The post `id` from POST /accounts/{accountId}/platform-posts:fetch, or its permalink.' },
      text: { type: 'string', description: "The reply, held to the network's character limit." },
      commentId: { type: 'string', description: 'The comment to answer. Omit to reply to the post itself.' },
    },
  },
  AccountCommentReplied: {
    type: 'object',
    required: ['accountId', 'platformPostId', 'platform', 'comment'],
    properties: {
      accountId: { type: 'string' },
      platformPostId: { type: 'string' },
      platform: { type: 'string' },
      comment: { $ref: 'Comment' },
    },
  },
  Account: {
    type: 'object',
    required: ['object', 'id', 'workspaceId', 'platform', 'name', 'active', 'tokenHealth'],
    properties: {
      object: { const: 'account' },
      id: { type: 'string' },
      workspaceId: { type: 'string' },
      platform: { type: 'string' },
      name: { type: 'string' },
      handle: { type: ['string', 'null'] },
      accountType: { type: ['string', 'null'] },
      active: { type: 'boolean' },
      tokenHealth: { type: 'string' },
      connectedAt: isoDate,
      platformHold: {
        type: 'object',
        description:
          'Present while the platform holds a working connection: `instagram_checkpoint` (the owner clears a notice in Instagram) or `threads_checkpoint` (the same in Threads) or `facebook_checkpoint` (the same on facebook.com, for a Facebook Page) or `instagram_action_blocked` (posts held until `until`) or `instagram_account_restricted` (Instagram restricted the account; the owner clears it in Instagram) or `x_account_restricted` (the owner clears it in X) or `pinterest_app_access` (Pinterest refuses Antwork\'s app access to the account; on Antwork\'s side, so post on Pinterest directly meanwhile). Reconnecting does not lift it; `advice` says what does.',
        required: ['kind', 'since', 'advice'],
        properties: {
          kind: { enum: ['instagram_checkpoint', 'threads_checkpoint', 'facebook_checkpoint', 'instagram_action_blocked', 'instagram_account_restricted', 'x_account_restricted', 'pinterest_app_access'] },
          since: { type: 'string', format: 'date-time' },
          until: { type: 'string', format: 'date-time' },
          advice: { type: 'string' },
        },
      },
      channelUrl: {
        type: 'string',
        format: 'uri',
        description: "YouTube only: the channel's public URL, to tell a brand account's channel from the personal one.",
      },
    },
  },
  AccountList: {
    type: 'object',
    required: ['object', 'accounts'],
    properties: {
      object: { const: 'list' },
      accounts: { type: 'array', items: { $ref: 'Account' } },
    },
  },
  SettingField: {
    type: 'object',
    required: ['key', 'label', 'type'],
    properties: {
      key: { type: 'string' },
      label: { type: 'string' },
      type: {
        type: 'string',
        enum: ['enum', 'bool', 'text', 'url', 'tags', 'thread', 'captions', 'usernames'],
        description:
          '`tags`: a list of strings (or one comma-separated string); `maxLength` is their total as the platform counts it. ' +
          '`usernames`: a list of usernames (Instagram `collaborators`), at most `maxItems`.',
      },
      options: { type: 'array', items: { type: 'object', properties: { value: { type: 'string' }, label: { type: 'string' } } } },
      default: {},
      maxLength: { type: 'integer' },
      maxItems: { type: 'integer' },
      placeholder: { type: 'string' },
    },
  },
  PostingSettings: {
    type: 'object',
    description:
      'The account owner’s own posting rules, enforced like the platform caps (`account_limit_reached`): a daily maximum under the platform’s, a minimum gap between posts, and weekly slots that `scheduledFor: "next_slot"` fills.',
    properties: {
      maxPostsPerDay: { type: 'integer', minimum: 1, description: 'At most this many posts in any 24 hours, at most the platform’s cap.' },
      minGapMinutes: { type: 'integer', minimum: 1, maximum: 1440 },
      timezone: { type: 'string', description: 'IANA zone of `slots`; the workspace’s when absent, else UTC.' },
      slots: {
        type: 'array',
        maxItems: 50,
        items: {
          type: 'object',
          required: ['day', 'time'],
          properties: {
            day: { type: 'integer', minimum: 1, maximum: 7, description: '1 = Monday … 7 = Sunday.' },
            time: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', description: 'Local time, HH:MM.' },
          },
        },
      },
    },
  },
  AccountUpdate: {
    type: 'object',
    required: ['posting'],
    properties: {
      posting: {
        type: 'object',
        description: 'Fields to change; `null` removes one. `slots: []` or `null` removes the slots.',
        properties: {
          maxPostsPerDay: { type: ['integer', 'null'] },
          minGapMinutes: { type: ['integer', 'null'] },
          timezone: { type: ['string', 'null'] },
          slots: { type: ['array', 'null'], items: { type: 'object', properties: { day: { type: 'integer' }, time: { type: 'string' } } } },
        },
      },
    },
  },
  AccountDetail: {
    allOf: [
      { $ref: 'Account' },
      {
        type: 'object',
        required: ['settings'],
        properties: {
          settings: { type: 'array', items: { $ref: 'SettingField' } },
          boards: {
            type: ['array', 'null'],
            description: 'Pinterest only. Null when Pinterest refused the lookup.',
            items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
          },
          boardsError: { type: 'string' },
          slackChannels: {
            type: ['array', 'null'],
            description: 'Slack only: the channels the person who connected the account is a member of, as `{id, name}` (`#name`). Null when Slack could not be asked.',
            items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
          },
          defaultSlackChannel: {
            type: ['object', 'null'],
            description: 'Slack only: where a post with no `channel` goes, the channel of the last published post. Null until a post names one; a Slack post with neither is refused (`slack_channel_required`).',
            properties: { id: { type: 'string' }, name: { type: ['string', 'null'] } },
          },
          reconnect: { type: 'boolean' },
          dailyPostCap: {
            type: ['object', 'null'],
            description: "Posts this account may publish per rolling 24 hours on the owner's plan, and what is left. `remaining` subtracts both the posts published in the last 24 hours and those scheduled in the next 24, as the cap check does. `publishedLast24h` and `remaining` are absent when the count could not be read.",
            properties: {
              limit: { type: 'integer' },
              windowHours: { const: 24 },
              tier: { type: 'string', enum: ['free', 'paid'] },
              publishedLast24h: { type: 'integer' },
              scheduledNext24h: { type: 'integer' },
              remaining: { type: 'integer' },
              platformLimit: { type: 'integer', description: "The platform's maximum on the plan, when the owner set a lower `accountLimit`." },
              accountLimit: { type: 'integer', description: 'The owner’s own daily maximum (`posting.maxPostsPerDay`); then it is `limit`.' },
              limitSource: { type: 'string', enum: ['plan', 'owner'], description: 'Whose limit `limit` is: the plan’s platform cap, or the owner’s lower `accountLimit`.' },
              minGapMinutes: { type: 'integer', description: 'The owner’s minimum gap between this account’s posts.' },
              nextFreeAt: {
                type: ['string', 'null'],
                format: 'date-time',
                description: 'The earliest time a new post fits the cap and the minimum gaps (now, when there is room and no gap rule), or null when nothing fits in the next two days. Absent when it could not be read. MCP get_post_context’s `nextFreeAt`.',
              },
            },
          },
          posting: { oneOf: [{ $ref: 'PostingSettings' }, { type: 'null' }] },
          recentPosts: {
            type: 'array',
            description: 'With `include=recentPosts`: up to 15 of the account’s posts, its voice, text cut at 600 characters.',
            items: {
              type: 'object',
              properties: { text: { type: 'string' }, publishedAt: { type: ['string', 'null'] }, metrics: { type: 'object' } },
            },
          },
          bestTimes: { type: 'object', description: 'With `include=bestTimes`: the suggested posting times the composer shows.' },
        },
      },
    ],
  },
  PlatformPosts: {
    type: 'object',
    required: ['object', 'accountId', 'platform', 'posts', 'postCount'],
    properties: {
      object: { const: 'platform_posts' },
      accountId: { type: 'string' },
      workspaceId: { type: 'string' },
      platform: { type: 'string' },
      accountName: { type: 'string' },
      accountHandle: { type: 'string' },
      unsupported: { const: true, description: 'This account cannot be read back (a LinkedIn personal profile).' },
      unsupportedReason: { type: 'string' },
      cachedAt: {
        type: 'string',
        description: 'X only: these posts come from a read made at this time and kept up to a week (X bills per post read). Publishing through Antwork drops the kept read.',
      },
      nextCursor: {
        type: 'string',
        description:
          'Instagram and TikTok: the account has older posts; send this as `cursor` for the next page. Absent on the last page and on every other network, which answers its newest posts only.',
      },
      posts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            text: { type: 'string' },
            publishedAt: { type: ['string', 'null'], description: 'When it was published; null on a scheduled post.' },
            scheduled: {
              const: true,
              description: 'YouTube only: a video scheduled in Studio, not published yet. Absent on every published post.',
            },
            scheduledFor: { type: 'string', description: 'With `scheduled`: when YouTube will publish it, ISO 8601.' },
            engagementMetrics: { type: ['object', 'null'] },
            mediaType: { type: ['string', 'null'] },
            permalink: { type: ['string', 'null'] },
            mediaUrls: {
              type: 'array',
              items: { type: 'string' },
              description:
                'The post’s files where the platform’s read gives them (Instagram, Facebook, Threads, Pinterest, Mastodon; Bluesky images), ready for `POST /api/v1/media` `{url}`. Platform links expire within hours or days.',
            },
            previewUrl: {
              type: 'string',
              description:
                'A small JPEG of the post (a video’s cover or thumbnail, else its first image) on `api.antwork.io`, which opens without a key for 24 hours. Instagram, Facebook, Threads, YouTube, TikTok, Pinterest and Bluesky; never X, LinkedIn or Mastodon. Absent when the post has no image.',
            },
            durationSeconds: {
              type: 'integer',
              description: 'A video’s length in seconds: YouTube, TikTok and Mastodon. The other networks’ reads do not give it.',
            },
          },
        },
      },
      postCount: { type: 'integer', description: 'Published posts in `posts`; scheduled ones are not counted.' },
      scheduledCount: { type: 'integer', description: 'Scheduled YouTube videos in `posts`, when there are any.' },
    },
  },
  PlatformPostsFetch: {
    type: 'object',
    additionalProperties: false,
    properties: {
      maxPosts: { type: 'integer', minimum: 1, maximum: 25, default: 10, description: 'Posts to return.' },
      cursor: {
        type: 'string',
        description: 'With `source: "own"` on Instagram or TikTok: the `nextCursor` of this account’s previous answer, for the next older page.',
      },
      source: {
        enum: ['own', 'search', 'account'],
        default: 'own',
        description: '`own`: this account’s posts. `search` / `account`: other people’s public posts on this account’s network, read with its sign-in (paid plans).',
      },
      query: { type: 'string', maxLength: 200, description: 'With `source: "search"`: keywords or a `#hashtag`.' },
      handle: { type: 'string', maxLength: 200, description: 'With `source: "account"`: the creator’s handle (`user@server` on Mastodon).' },
      sinceDays: {
        type: 'integer',
        minimum: 1,
        maximum: 30,
        description: 'How far back. Default 7 for a search, 30 for a creator; X search reaches back 7.',
      },
    },
  },
  DiscoveredPosts: {
    type: 'object',
    required: ['object', 'accountId', 'platform', 'source', 'posts', 'postCount'],
    properties: {
      object: { const: 'discovered_posts' },
      accountId: { type: 'string', description: 'The account whose sign-in made the read.' },
      workspaceId: { type: 'string' },
      platform: { type: 'string' },
      accountName: { type: 'string' },
      accountHandle: { type: 'string' },
      source: { enum: ['search', 'account'] },
      query: { type: 'string' },
      handle: { type: 'string' },
      sinceDays: { type: 'integer' },
      cached: { type: 'boolean', description: 'Served from the copy kept for a day.' },
      scoreBasis: {
        enum: ['followers', 'set', 'author', null],
        description: 'What `outlierScore` compares against: engagement per follower across the results, the raw signal across them, or the creator’s own median.',
      },
      unsupported: { const: true, description: 'This network gives apps no way to read other people’s posts.' },
      unsupportedReason: { type: 'string' },
      note: { type: 'string', description: 'Something the read could not honour as asked.' },
      posts: {
        type: 'array',
        description: 'Best `outlierScore` first.',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            text: { type: 'string' },
            url: { type: ['string', 'null'] },
            author: {
              type: 'object',
              properties: { handle: { type: 'string' }, name: { type: 'string' }, followers: { type: ['integer', 'null'] } },
            },
            publishedAt: { type: ['string', 'null'] },
            format: { enum: ['text', 'image', 'carousel', 'video', 'link'] },
            metrics: {
              type: 'object',
              description: 'The public counters the network shows: likes, comments, shares, quotes, bookmarks, views.',
            },
            signal: { type: 'number', description: 'Likes + comments + shares (+ quotes, bookmarks), or views on YouTube.' },
            outlierScore: { type: 'number', description: 'How many times its usual the post did; 1 is typical.' },
            traits: {
              type: 'object',
              properties: {
                length: { type: 'string' },
                firstLine: { type: 'string' },
                hashtags: { type: 'integer' },
                hasLink: { type: 'boolean' },
                hasQuestion: { type: 'boolean' },
              },
            },
          },
        },
      },
      postCount: { type: 'integer' },
    },
  },
  Usage: {
    type: 'object',
    required: ['object', 'plan', 'posts', 'workspaces'],
    properties: {
      object: { const: 'usage' },
      plan: { type: 'string' },
      posts: {
        type: 'object',
        description: 'Posts committed this billing cycle. With `unlimited: true` nothing is counted: `used` is 0, `limit` and `remaining` null.',
        properties: {
          used: { type: 'integer' },
          limit: { type: ['integer', 'null'] },
          remaining: { type: ['integer', 'null'] },
          unlimited: { type: 'boolean' },
          cycleStart: { type: 'string', format: 'date-time' },
          cycleEnd: { type: 'string', format: 'date-time' },
          usageUnavailable: { const: true, description: 'The count could not be taken; `used` is unknown.' },
        },
      },
      workspaces: {
        type: 'object',
        properties: {
          used: { type: 'integer' },
          limit: { type: ['integer', 'null'] },
          remaining: { type: ['integer', 'null'] },
          unlimited: { type: 'boolean' },
        },
      },
      billing: {
        type: 'object',
        description: 'Where to change the plan and what is time-limited or scheduled. Present for accounts on the Free/Pro/Business/Scale/Agency plans.',
        required: ['billingUrl'],
        properties: {
          billingUrl: { type: 'string', format: 'uri', description: 'The plan page: upgrade, switch, cancel, claim the founding offer.' },
          interval: { enum: ['month', 'year'], description: "A paid plan's billing period." },
          renewsAt: { type: 'string', format: 'date-time', description: 'When a paid plan renews, or ends if `cancelsAtPeriodEnd`.' },
          cancelsAtPeriodEnd: { const: true, description: 'The paid plan moves to Free at `renewsAt`.' },
          scheduledChange: {
            type: 'object',
            description: 'A downgrade waiting for the renewal.',
            properties: {
              plan: { type: 'string' },
              interval: { enum: ['month', 'year'] },
              at: { type: ['string', 'null'], format: 'date-time' },
            },
          },
          foundingOffer: {
            type: 'object',
            description: '`percentOff` off the first year of any yearly plan, bought before `endsAt`. Only while the account can still take it.',
            properties: { percentOff: { type: 'integer' }, endsAt: { type: 'string', format: 'date-time' } },
          },
          launchOffer: {
            type: 'object',
            description: 'A time-limited offer open to every account: `percentOff` off the first year of any yearly plan, bought before `endsAt`.',
            properties: { percentOff: { type: 'integer' }, endsAt: { type: 'string', format: 'date-time' } },
          },
          blackFridayOffer: {
            type: 'object',
            description: 'The Black Friday offer, for accounts not paying: `percentOff` off the first year of any yearly plan, bought before `endsAt`.',
            properties: { percentOff: { type: 'integer' }, endsAt: { type: 'string', format: 'date-time' } },
          },
          holidayOffer: {
            type: 'object',
            description: 'The holiday sale, for accounts not paying: `percentOff` off the first year of any yearly plan, bought before `endsAt`. Monthly plans keep their price.',
            properties: { percentOff: { type: 'integer' }, endsAt: { type: 'string', format: 'date-time' } },
          },
          activeOffer: {
            type: 'object',
            description: 'Whichever of the offers above applies, priced for Pro: the first-year price and a yearly checkout link. Absent for paying and comped accounts.',
            properties: {
              kind: { type: 'string', enum: ['founding', 'black_friday', 'holiday', 'launch'] },
              percentOff: { type: 'integer' },
              endsAt: { type: 'string', format: 'date-time' },
              plan: { type: 'string' },
              planName: { type: 'string' },
              yearlyPriceUsd: { type: 'number' },
              firstYearPriceUsd: { type: 'number' },
              checkoutUrl: { type: 'string', format: 'uri' },
            },
          },
          unlimitedPostsUntil: { type: 'string', format: 'date-time', description: 'Unlimited posts end then; Free allows `postsPerMonthAfter` a month after.' },
          postsPerMonthAfter: { type: 'integer' },
        },
      },
      x: {
        type: 'object',
        description: "X this billing cycle: X charges Antwork per post, more with a link. Plain X posts run to a fair-use ceiling; link posts to the number the plan includes, then one prepaid link credit each. Present for accounts on the Free/Pro/Business/Scale/Agency plans.",
        required: ['posts', 'fairUseCeiling', 'linksAllowed', 'linkPostsIncluded', 'linkPosts', 'linkCredits', 'cycleEnd'],
        properties: {
          posts: { type: 'integer', description: 'X posts committed this cycle.' },
          fairUseCeiling: { type: ['integer', 'null'], description: 'Null: no ceiling (Free is bounded by its monthly posts instead).' },
          linksAllowed: { type: 'boolean', description: 'False on Free: an X post with a link is refused with `x_link_requires_paid`.' },
          linkPostsIncluded: { type: ['integer', 'null'] },
          linkPosts: { type: 'integer', description: 'X posts with a link committed this cycle.' },
          linkCredits: { type: 'integer', description: 'Prepaid X link credits left, spent past the included link posts.' },
          cycleEnd: { type: 'string', format: 'date-time' },
        },
      },
      trialNotice: {
        type: 'object',
        description: "The trial's end: present in its last 2 days (`ending`) and the week after the move to Free (`ended`). `userMessage` is one sentence for the user, with the plan page link.",
        required: ['state', 'plan', 'endsAt', 'free', 'accountsPaused', 'upgradeUrl', 'userMessage', 'instruction'],
        properties: {
          state: { enum: ['ending', 'ended'] },
          plan: { type: 'string', description: 'The plan tried (`pro`, `business`, `scale`, `agency`).' },
          endsAt: { type: 'string', format: 'date-time' },
          daysLeft: { type: 'integer', description: 'Whole days until the end, rounded up. `ending` only.' },
          free: {
            type: 'object',
            description: 'What Free keeps.',
            properties: {
              accounts: { type: 'integer' },
              postsPerMonth: { type: ['integer', 'null'] },
              analytics: { type: 'boolean' },
            },
          },
          accountsPaused: { type: 'integer', description: '`ending`: accounts that will pause. `ended`: accounts paused now.' },
          upgradeUrl: { type: 'string', format: 'uri' },
          userMessage: { type: 'string' },
          offers: {
            type: 'object',
            description: 'The trial-end offers this account can take now; absent when none is open.',
            required: ['advice'],
            properties: {
              firstMonthOff: {
                type: 'object',
                description: 'The first month of a monthly plan at `percentOff` off, from 2 days before the trial ends to 48 hours after.',
                properties: {
                  percentOff: { type: 'number' },
                  plan: { type: 'string' },
                  planName: { type: 'string' },
                  priceUsd: { type: 'number', description: 'The first month with the offer.' },
                  fullPriceUsd: { type: 'number', description: "The plan's monthly list price." },
                  endsAt: { type: 'string', format: 'date-time' },
                  checkoutUrl: { type: 'string', format: 'uri', description: 'Opens the monthly Checkout, which applies the discount.' },
                },
              },
              firstYearOff: {
                type: 'object',
                description: 'The other choice beside `firstMonthOff`: the first year of a yearly plan at `percentOff` off, in the same window, when that offer is on.',
                properties: {
                  percentOff: { type: 'number' },
                  plan: { type: 'string' },
                  planName: { type: 'string' },
                  priceUsd: { type: 'number', description: 'The first year with the offer.' },
                  fullPriceUsd: { type: 'number', description: "The plan's yearly list price." },
                  endsAt: { type: 'string', format: 'date-time' },
                  checkoutUrl: { type: 'string', format: 'uri', description: 'Opens the yearly Checkout, which applies the discount.' },
                },
              },
              reviewBonus: {
                type: 'object',
                description: 'More trial days for an honest review, good or bad, once per account; written by the person in the app.',
                properties: {
                  days: { type: 'integer' },
                  testimonialUrl: { type: 'string', format: 'uri' },
                },
              },
              advice: { type: 'string', description: 'One sentence offering them, with the links.' },
            },
          },
          instruction: { type: 'string', description: 'For an AI caller: what to do with `userMessage` (and `offers.advice`).' },
        },
      },
    },
  },
  Workspace: {
    type: 'object',
    required: ['object', 'id', 'name', 'brandVersion'],
    properties: {
      object: { const: 'workspace' },
      id: { type: 'string' },
      name: { type: 'string' },
      website: { type: ['string', 'null'] },
      logoUrl: { type: ['string', 'null'] },
      timezone: { type: ['string', 'null'] },
      preferredTimes: { type: 'array', items: { type: 'string', pattern: '^\\d{2}:\\d{2}$' }, description: 'Preferred posting times, HH:MM in `timezone`.' },
      tagOutboundLinks: { type: 'boolean', description: "UTM tags on links to the workspace's own website when a post publishes." },
      brandVersion: { type: 'integer', description: 'Bumped when the identity or settings change.' },
      createdAt: isoDate,
      updatedAt: isoDate,
    },
  },
  WorkspaceList: {
    type: 'object',
    required: ['object', 'workspaces'],
    properties: {
      object: { const: 'list' },
      workspaces: { type: 'array', items: { $ref: 'Workspace' } },
    },
  },
  Platform: {
    type: 'object',
    required: ['object', 'id', 'name', 'text', 'media', 'dailyPostCap', 'mentions', 'settings'],
    properties: {
      object: { const: 'platform' },
      id: { type: 'string' },
      name: { type: 'string' },
      text: {
        type: 'object',
        properties: {
          limit: { type: ['integer', 'null'] },
          required: { type: 'boolean' },
          requiredWithMedia: { type: 'boolean', description: 'Text is still required when media is attached. False: media alone publishes.' },
          counting: { type: 'string', enum: ['weighted', 'graphemes', 'characters'] },
        },
      },
      media: {
        type: 'object',
        properties: {
          required: { type: 'boolean' },
          maxItems: { type: 'integer' },
          canMixImageAndVideo: { type: 'boolean' },
          types: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              properties: {
                extensions: { type: 'array', items: { type: 'string' } },
                mimeTypes: { type: 'array', items: { type: 'string' } },
                maxSizeBytes: { type: 'integer' },
                maxItems: { type: 'integer' },
                maxDurationSeconds: { type: ['integer', 'null'] },
                aspectRatios: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
      },
      dailyPostCap: {
        type: 'object',
        properties: { free: { type: ['integer', 'null'] }, paid: { type: ['integer', 'null'] } },
      },
      mentions: {
        type: 'object',
        properties: { links: { type: 'string' }, maxPerPost: { type: ['integer', 'null'] } },
      },
      derivedTitleLimit: { type: ['integer', 'null'] },
      settings: { type: 'array', items: { $ref: 'SettingField' } },
    },
  },
  PlatformList: {
    type: 'object',
    required: ['object', 'platforms'],
    properties: {
      object: { const: 'list' },
      platforms: { type: 'array', items: { $ref: 'Platform' } },
    },
  },
  Media: {
    type: 'object',
    required: ['object', 'id', 'workspaceId', 'url', 'name', 'type'],
    properties: {
      object: { const: 'media' },
      id: { type: 'string' },
      workspaceId: { type: 'string' },
      url: { type: 'string', description: 'What `media` on a post takes.' },
      name: { type: 'string' },
      type: { type: 'string', enum: ['image', 'video', 'document'] },
      size: { type: 'integer' },
      durationSec: { type: ['number', 'null'] },
      uploadedAt: isoDate,
    },
  },
  MediaCreate: {
    type: 'object',
    description: 'Exactly one of `url`, `urls` and `upload`.',
    properties: {
      url: { type: 'string', description: 'A public link to the image, video or PDF itself; the server fetches it.' },
      urls: {
        type: 'array',
        minItems: 1,
        maxItems: 10,
        items: { type: 'string' },
        description: 'Up to 10 public links, fetched in order (a carousel). Attached to `attachToPostIds` only when every link stored a file.',
      },
      upload: {
        type: 'object',
        required: ['filename', 'mimeType', 'size'],
        description: 'A file you hold: the answer is a one-time `uploadUrl` to PUT its bytes to.',
        properties: {
          filename: { type: 'string' },
          mimeType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'video/mp4', 'video/quicktime', 'video/webm', 'application/pdf'] },
          size: { type: 'integer', description: 'Bytes. Images up to 10 MB, video and PDF up to 1 GB.' },
        },
      },
      workspaceId: { type: 'string', description: 'Required when the account has more than one workspace.' },
      attachToPostIds: { type: 'array', maxItems: 20, items: { type: 'string' }, description: 'Posts to append the file to.' },
    },
  },
  MediaCreated: {
    allOf: [
      { $ref: 'Media' },
      {
        type: 'object',
        properties: {
          attached: { type: 'array', items: { type: 'string' }, description: 'With `attachToPostIds`: the posts it was added to.' },
          notAttached: {
            type: 'array',
            items: {
              type: 'object',
              properties: { postId: { type: 'string' }, reason: { type: 'string' }, message: { type: 'string' } },
            },
            description: 'With `attachToPostIds`: the posts it was not added to, and why (a published post).',
          },
        },
      },
    ],
  },
  MediaBatch: {
    type: 'object',
    description:
      'With `urls`: every link stored a file (201), `media` in the order sent. When any link failed the answer is that first failure\'s status with `error`, `failedCount`, `storedMediaIds` (files already in the library) and nothing attached. MCP add_media(urls=[...]).',
    required: ['object', 'results'],
    properties: {
      object: { const: 'media_batch' },
      media: { type: 'array', items: { $ref: 'Media' } },
      results: {
        type: 'array',
        description: 'One per link, in order.',
        items: {
          type: 'object',
          required: ['sourceUrl', 'status'],
          properties: {
            sourceUrl: { type: 'string' },
            status: { type: 'string', enum: ['stored', 'failed'] },
            reused: { type: 'boolean', description: 'Stored from this link in the last 24 hours, so not fetched again.' },
            media: { $ref: 'Media' },
            code: { type: 'string', description: 'Why this link stored nothing: the code `{url}` answers alone.' },
            message: { type: 'string' },
            remoteStatus: { type: 'integer', description: 'With `remote_http_error`: the host\'s HTTP status.' },
            skipped: { type: 'boolean', description: 'Not fetched: its host answered 401/403 to an earlier link in this call.' },
          },
        },
      },
      failedCount: { type: 'integer' },
      storedMediaIds: { type: 'array', items: { type: 'string' } },
      attached: { type: 'array', items: { type: 'string' } },
      notAttached: {
        type: 'array',
        items: { type: 'object', properties: { postId: { type: 'string' }, reason: { type: 'string' }, message: { type: 'string' } } },
        description: 'A published post, or `incomplete_media_set` when a link failed.',
      },
    },
  },
  PostMediaFit: {
    type: 'object',
    required: ['object', 'mode', 'fitted', 'fitNotes', 'post'],
    properties: {
      object: { const: 'post_media_fit' },
      mode: { type: 'string', enum: ['crop', 'pad'] },
      fitted: {
        type: 'array',
        description: 'Each image replaced on the post by its fitted copy, a new library item.',
        items: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'The image it replaced; it stays in the library.' },
            url: { type: 'string' },
            mediaId: { type: 'string' },
            width: { type: 'integer' },
            height: { type: 'integer' },
          },
        },
      },
      fitNotes: {
        type: 'array',
        description: 'Images left as they were, and why.',
        items: {
          type: 'object',
          properties: {
            url: { type: 'string' },
            reason: { type: 'string', enum: ['no_ratio_rule', 'not_in_storage', 'unreadable', 'storage_limit_reached', 'store_failed'] },
            message: { type: 'string' },
          },
        },
      },
      notApplied: {
        type: 'object',
        description: 'A scheduled post the fitted list would not publish with: it kept its media (`publish_blocked`).',
        properties: { reason: { type: 'string' }, message: { type: 'string' }, refusal: { type: 'object' } },
      },
      originalityWarning: { type: 'object' },
      post: { $ref: 'PostDetail' },
    },
  },
  PostMediaFitBody: {
    type: 'object',
    required: ['mode'],
    properties: {
      mode: { type: 'string', enum: ['crop', 'pad'], description: '`crop` cuts the edges to the ratio; `pad` keeps the whole image and adds white bars.' },
    },
  },
  MediaUpload: {
    type: 'object',
    required: ['object', 'uploadUrl', 'method', 'expiresAt', 'attachesTo', 'maxBytes'],
    properties: {
      object: { const: 'media_upload' },
      uploadUrl: { type: 'string', description: 'PUT the raw bytes here, once. Its JSON answer has the `mediaId` and `url`.' },
      method: { const: 'PUT' },
      expiresAt: { type: 'string', format: 'date-time', description: 'Start the upload before this; a long upload may finish after it.' },
      attachesTo: { type: 'array', items: { type: 'string' }, description: 'The posts the file is appended to when it lands.' },
      maxBytes: { type: 'integer' },
    },
  },
  MediaList: {
    type: 'object',
    required: ['object', 'media', 'nextCursor'],
    properties: {
      object: { const: 'list' },
      media: { type: 'array', items: { $ref: 'Media' } },
      nextCursor: { type: ['string', 'null'] },
    },
  },
  MediaDeleted: {
    type: 'object',
    required: ['object', 'id', 'deleted'],
    properties: { object: { const: 'media_deleted' }, id: { type: 'string' }, deleted: { const: true } },
  },
  MetricCell: {
    type: 'object',
    required: ['value', 'state'],
    properties: {
      value: { type: ['number', 'null'], description: 'Null unless `state` is `measured`; never 0 for unknown.' },
      state: { type: 'string', description: '`measured`, `unsupported` (the platform cannot supply it), `unreadable` (a carried-forward value), or not yet measured.' },
      basis: { type: 'string' },
      reason: { type: 'string' },
      asOf: { type: 'string', format: 'date-time' },
    },
  },
  EngagementHistory: {
    type: 'object',
    required: ['object', 'schema', 'rows', 'rowCount', 'workspaceId', 'days'],
    properties: {
      object: { const: 'engagement_history' },
      schema: {
        type: 'object',
        description: 'Column names and BigQuery-style types (STRING, INTEGER, DATE, BOOL); every column is NULLABLE.',
        properties: {
          fields: {
            type: 'array',
            items: { type: 'object', properties: { name: { type: 'string' }, type: { type: 'string' }, mode: { const: 'NULLABLE' } } },
          },
        },
      },
      rows: {
        type: 'array',
        description:
          'Workspace: date, platform (`all` for the day), likes, comments, shares, impressions, reachBasis, reach, saves, clicks, bookmarks, linkClicks, profileVisits, follows, watchTimeSeconds, degraded, awaitingPermission. Post: date, platform, cumulative* and daily* for each counter, spanDays, unreadableFields, awaitingPermission.',
        items: { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean', 'null'] } },
      },
      rowCount: { type: 'integer' },
      workspaceId: { type: 'string' },
      postId: { type: 'string', description: 'With `postId` only.' },
      days: { type: ['integer', 'null'] },
      startDate: { type: 'string', format: 'date' },
      endDate: { type: 'string', format: 'date' },
      platforms: { type: 'array', items: { type: 'string' } },
      platformTotals: { type: 'object', additionalProperties: { type: 'object', additionalProperties: { type: 'number' } } },
      rangeTotals: { type: 'object', additionalProperties: { type: ['number', 'null'] } },
      followers: {
        type: 'object',
        description: 'A second table, one row per (date, account): date, accountId, accountName, platform, followers (null, never 0, when not counted), dailyChange, approximate, unavailableReason.',
      },
      message: { type: 'string', description: 'Present when there is no daily data yet.' },
    },
  },
  Performance: {
    type: 'object',
    required: ['object', 'workspaceId', 'window', 'platforms', 'rows', 'rowCount'],
    properties: {
      object: { const: 'performance' },
      workspaceId: { type: 'string' },
      window: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } } },
      accounts: { type: 'array', items: { type: 'object' } },
      platforms: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            platform: { type: 'string' },
            postCount: { type: 'integer' },
            totals: { type: 'object', additionalProperties: { type: ['number', 'null'] } },
            engagement: { type: ['number', 'null'] },
            rate: { type: ['number', 'null'] },
            skipped: { type: 'integer' },
            syncedAt: { type: ['string', 'null'] },
            oldestAsOf: { type: ['string', 'null'] },
          },
        },
      },
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            postId: { type: 'string' },
            platform: { type: 'string' },
            text: { type: 'string' },
            publishedAt: { type: ['string', 'null'] },
            accountId: { type: 'string' },
            campaignId: { type: 'string' },
            goal: { type: 'string', description: "The post's goal, when it has one." },
            url: { type: 'string', description: 'The post on the platform, when the publish recorded a link.' },
            metrics: { type: 'object', additionalProperties: { $ref: 'MetricCell' } },
            engagement: { type: ['number', 'null'] },
            rate: { type: ['number', 'null'] },
            degraded: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      rowCount: { type: 'integer' },
      degradedRows: { type: 'integer' },
      previous: { type: 'array', description: 'With `compare`: the platform totals over the preceding window.' },
      coverage: {
        type: 'object',
        description: 'What these numbers count, as MCP get_performance\'s `coverage`: only posts published through Antwork, and per account how many the platform listed that are not (from reads Antwork already holds; no platform call).',
        properties: {
          from: { type: ['string', 'null'] },
          to: { type: ['string', 'null'] },
          scope: { const: 'published_through_antwork' },
          platforms: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                platform: { type: 'string' },
                posts: { type: 'integer' },
                impressionsMeasured: { type: 'integer' },
                impressionsNotMeasured: { type: 'integer' },
              },
            },
          },
          notThroughAntwork: {
            type: 'array',
            description: 'Absent when nothing is known; absence is not "none".',
            items: {
              type: 'object',
              properties: {
                accountId: { type: 'string' },
                platform: { type: 'string' },
                posts: { type: 'integer', description: 'Posts the platform listed in the window that were not published through Antwork.' },
                atLeast: { type: 'boolean', description: 'The stored read was full, so there may be more.' },
                readAt: { type: 'string', format: 'date-time' },
              },
            },
          },
          note: { type: 'string' },
        },
      },
      findings: { $ref: 'PerformanceFindings' },
      derivedMetricsNote: {
        type: 'string',
        description: 'Present when a YouTube account or post is in view: rates, averages, rankings and findings are calculated by Antwork from YouTube data, not provided by YouTube (YouTube API Services derived-metrics terms).',
      },
    },
  },
  PerformanceTable: {
    type: 'object',
    description:
      'With `format=table`: the counters people paste into a sheet. A null is a metric not measured or not reported by that platform, never a 0. The same table MCP get_performance(format="table") returns.',
    required: ['object', 'workspaceId', 'format', 'window', 'columns', 'rows', 'rowCount', 'followerColumns', 'followers'],
    properties: {
      object: { const: 'performance_table' },
      workspaceId: { type: 'string' },
      format: { const: 'table' },
      window: { type: 'object', properties: { from: { type: ['string', 'null'] }, to: { type: ['string', 'null'] } } },
      columns: { type: 'array', items: { type: 'string' }, description: 'The keys of each row, in sheet order.' },
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            postId: { type: 'string' },
            account: { type: ['string', 'null'] },
            platform: { type: ['string', 'null'] },
            publishedAt: { type: ['string', 'null'] },
            url: { type: ['string', 'null'], description: 'The post on the platform, when the publish recorded a link.' },
            likes: { type: ['integer', 'null'] },
            comments: { type: ['integer', 'null'] },
            shares: { type: ['integer', 'null'] },
            impressions: { type: ['integer', 'null'] },
            reach: { type: ['integer', 'null'] },
            saves: { type: ['integer', 'null'] },
            clicks: { type: ['integer', 'null'] },
          },
        },
      },
      rowCount: { type: 'integer' },
      followerColumns: { type: 'array', items: { type: 'string' } },
      followers: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            accountId: { type: 'string' },
            account: { type: ['string', 'null'] },
            platform: { type: ['string', 'null'] },
            followers: { type: 'integer', description: 'The latest count in the window.' },
            change: { type: ['integer', 'null'], description: 'Since the first count in the window; null with one reading.' },
            from: { type: 'string', description: 'Date of the first count (YYYY-MM-DD).' },
            to: { type: 'string', description: 'Date of the latest count.' },
          },
        },
      },
      note: { type: 'string' },
      message: { type: 'string' },
      derivedMetricsNote: { type: 'string', description: 'Present when a YouTube account or post is in view: what Antwork calculates from YouTube data, as opposed to YouTube\'s own counts.' },
    },
  },
  PerformanceFindings: {
    type: 'object',
    description:
      'With `findings`: what the window says, each a comparison of numbers in the report, with a floor below which it says there is not enough data. The same block MCP get_performance returns.',
    properties: {
      timezone: { type: 'string', description: 'The workspace timezone the weekdays and hours are in.' },
      comparison: {
        type: 'object',
        description: 'Per platform, this window against the preceding one of equal length. Reach is compared only when both windows count the same thing (`basis`).',
        properties: {
          previousFrom: { type: ['string', 'null'] },
          previousTo: { type: ['string', 'null'] },
          platforms: { type: 'array', items: { type: 'object' } },
        },
      },
      ranking: {
        type: 'object',
        description: 'The top and bottom three posts by engagement rate, and the traits most of the top ones share and fewer bottom ones do; `enoughData: false` under six rated posts.',
      },
      bestWindows: { type: 'array', items: { type: 'object' }, description: "Per account: windows from its own posts, or labelled fallbacks when it has too few." },
      followers: { type: 'array', items: { type: 'object' }, description: 'Per account: first and last measured follower count in the window, the `change` and `changePct` (null from zero).' },
      postAgainToday: {
        type: 'array',
        items: { type: 'object' },
        description: 'Per account: posts in the last 24 hours, scheduled in the next 24, the usual count on posting days, and the daily cap.',
      },
      growth: {
        type: 'object',
        description:
          'Which posts brought followers: `measuredPosts`, `follows` (summed), up to three `topPosts` with `follows` and `profileVisits`, `sharedTraits` they have and the rest lack, and `notMeasuredOn` (platforms that report no per-post follows). `days`: on every platform with a follower count, per account the stretches between two counts with the most growth per day and the posts published in each (`best`), followers per day over stretches with posts and without (`withPosts`, `withoutPosts`), the `sharedTraits` of the posts in the best stretches, `enoughData` (from `needed` stretches) and `basis`: what coincided with growth, not proof of cause.',
      },
      networkWins: {
        type: 'object',
        description:
          'Posts in the window with a version on two networks or more: `comparedPosts`, per platform `wins`, `comparedPosts`, `winRate` (percent) and `medianRatio` (the winner over the runner-up on the posts it won), the `leader` (null on a tie), `unranked` (versions with no metrics read yet), `enoughData` (from `needed` posts), the latest `posts` with their best network, and a `summary`. Each post is ranked as in `VersionComparison`.',
      },
      digest: {
        type: 'object',
        description:
          'The window as a report: `published` (total, per platform), `engagement` against the previous window, `topPost`, net `followers` (with `changePct`), `failed`, `scheduledNext7Days`, and `lines`, the same in sentences.',
      },
    },
  },
  VersionComparison: {
    type: 'object',
    description:
      'With `postId` or `campaignId`: one post\'s versions on each network, ranked. The ranking is likes + comments + shares summed over only the fields every version measured (YouTube reports no shares, so a YouTube version is ranked on likes + comments against all), or views where no engagement field is shared. Views compare only where the platform counts plays. A null is not measured, never a 0. The same block MCP get_performance returns as `versions`.',
    required: ['object', 'workspaceId', 'campaignId', 'versions'],
    properties: {
      object: { const: 'version_comparison' },
      workspaceId: { type: 'string' },
      postId: { type: 'string' },
      campaignId: { type: ['string', 'null'] },
      message: { type: 'string', description: 'When the post went out on one account only.' },
      versions: {
        type: ['object', 'null'],
        description: 'Null for a post on one account.',
        properties: {
          campaignId: { type: 'string' },
          versionCount: { type: 'integer' },
          rankedBy: { enum: ['engagement', 'views', null] },
          comparedOn: { type: 'array', items: { type: 'string' }, description: 'The fields summed into each `score`.' },
          versions: {
            type: 'array',
            description: 'Best first; versions with nothing measured yet last, `rank: null`.',
            items: {
              type: 'object',
              properties: {
                postId: { type: 'string' },
                platform: { type: 'string' },
                accountId: { type: ['string', 'null'] },
                url: { type: ['string', 'null'] },
                publishedAt: { type: ['string', 'null'] },
                views: { type: ['number', 'null'] },
                reachBasis: { type: ['string', 'null'] },
                likes: { type: ['number', 'null'] },
                comments: { type: ['number', 'null'] },
                shares: { type: ['number', 'null'] },
                saves: { type: ['number', 'null'] },
                engagement: { type: ['number', 'null'] },
                rate: { type: ['number', 'null'], description: 'Engagement rate in percent, where the platform gives views or reach.' },
                score: { type: ['number', 'null'] },
                share: { type: ['number', 'null'], description: 'This version\'s share of the post\'s score, percent.' },
                rank: { type: ['integer', 'null'] },
              },
            },
          },
          winner: { type: ['object', 'null'], description: '`postId`, `platform`, `accountId`, `score`; null on a tie or with fewer than two ranked.' },
          runnerUp: { type: ['object', 'null'] },
          ratio: { type: ['number', 'null'], description: 'The winner\'s score over the runner-up\'s; null when the runner-up scored 0.' },
          tie: { type: 'boolean' },
          leaders: { type: 'array', items: { type: 'object' }, description: 'Per metric (views, likes, comments, shares, saves, rate) measured on two versions or more: the leading `platform`, `value`, `ratio` over the next and `of`.' },
          summary: { type: 'string' },
        },
      },
    },
  },
  ConnectUrls: {
    type: 'object',
    required: ['object', 'workspaceId', 'urls', 'alreadyConnected', 'notConnected', 'expiresAt'],
    properties: {
      object: { const: 'connect_urls' },
      workspaceId: { type: 'string' },
      urls: { type: 'object', additionalProperties: { type: 'string' }, description: 'Keyed by platform.' },
      alreadyConnected: { type: 'array', items: { type: 'string' } },
      notConnected: { type: 'array', items: { type: 'string' } },
      requirements: { type: 'object', additionalProperties: { type: 'string' }, description: 'What an account must be for its connect to succeed.' },
      expiresAt: { type: 'string', format: 'date-time' },
      connectAttempts: {
        type: 'array',
        description:
          "Present when the workspace started a connect in the last 24 hours: per platform, the latest attempt, how it ended (`reason` is the failure code, e.g. `no_facebook_pages`, `no_channel_found`, `user_denied`, `state_expired`; on `connected`, `same_channel_again` when YouTube granted a channel already connected, `same_account_again` when TikTok signed in as an account already connected) and `nextStep`, what gets the user past it.",
        items: {
          type: 'object',
          required: ['platform', 'outcome', 'at'],
          properties: {
            platform: { type: 'string' },
            outcome: { enum: ['started', 'abandoned', 'failed', 'connected'] },
            reason: { type: 'string' },
            at: { type: ['string', 'null'], format: 'date-time' },
            nextStep: { type: 'string' },
          },
        },
      },
      accountLimit: {
        type: 'object',
        description:
          "Present when the workspace owner's plan has no room for another account: a new account is refused before the platform's sign-in (reconnecting one still works). `upgradeUrl` is the plan page on the plan that holds one more; `chooseActiveUrl` opens the picker that pauses an account to free a slot. `canDecide` is false for a member: the owner upgrades or chooses.",
        required: ['reached', 'plan', 'used', 'limit', 'upgradeUrl', 'chooseActiveUrl', 'canDecide', 'message'],
        properties: {
          reached: { const: true },
          plan: { type: 'string' },
          used: { type: 'integer' },
          limit: { type: 'integer' },
          upgradeUrl: { type: 'string', format: 'uri' },
          upgradePlan: { type: 'string' },
          chooseActiveUrl: { type: 'string', format: 'uri' },
          canDecide: { type: 'boolean' },
          message: { type: 'string' },
          nextStep: { type: 'string' },
        },
      },
    },
  },
  Webhook: {
    type: 'object',
    required: ['object', 'id', 'workspaceId', 'url', 'events', 'status'],
    properties: {
      object: { const: 'webhook' },
      id: { type: 'string' },
      workspaceId: { type: 'string' },
      url: { type: 'string', format: 'uri' },
      events: {
        type: 'array',
        items: { enum: ['post.scheduled', 'post.published', 'post.failed', 'account.needs_reconnect', 'account.disconnected', 'routine.due'] },
      },
      description: { type: ['string', 'null'] },
      status: { enum: ['active', 'disabled'] },
      disabledReason: { type: ['string', 'null'], description: '`consecutive_failures` when Antwork switched it off, `user` when you did.' },
      consecutiveFailures: { type: 'integer', description: 'Events in a row that ended undelivered. At 20 the endpoint is disabled.' },
      lastDeliveryAt: { type: ['string', 'null'], format: 'date-time' },
      lastStatus: { type: ['integer', 'null'], description: 'The HTTP status of the last attempt, null when it never answered.' },
      createdAt: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  WebhookWithSecret: {
    allOf: [
      { $ref: 'Webhook' },
      {
        type: 'object',
        required: ['secret'],
        properties: { secret: { type: 'string', description: '`whsec_…`, shown this once. Verifies the `webhook-signature` header.' } },
      },
    ],
  },
  WebhookList: {
    type: 'object',
    required: ['object', 'webhooks'],
    properties: { object: { const: 'list' }, webhooks: { type: 'array', items: { $ref: 'Webhook' } } },
  },
  Recurrence: {
    type: 'object',
    description: 'A post set to repeat, or in its account\'s evergreen queue. The id is the source post\'s.',
    required: ['object', 'id', 'sourcePostId', 'workspaceId', 'kind', 'status', 'platform', 'accountId', 'made', 'variants'],
    properties: {
      object: { const: 'recurrence' },
      id: { type: 'string' },
      sourcePostId: { type: 'string' },
      workspaceId: { type: 'string' },
      kind: { enum: ['repeat', 'evergreen'] },
      status: { enum: ['active', 'paused', 'ended'] },
      statusReason: { type: 'string', description: 'Why Antwork paused or ended it: `plan`, `source_deleted`, `finished`, `unsupported_platform`.' },
      platform: { type: 'string' },
      accountId: { type: 'string' },
      repeat: { $ref: 'RepeatRule' },
      nextAt: { type: 'string', format: 'date-time', description: 'A repeat\'s next post time.' },
      evergreenPerWeek: { type: 'integer', description: 'Evergreen posts per week on this account.' },
      made: { type: 'integer', description: 'Posts made so far.' },
      variants: { type: 'array', items: { type: 'string' } },
      lastScheduledFor: { type: 'string', format: 'date-time' },
      lastPostId: { type: 'string' },
      lastSkip: {
        type: 'object',
        description: 'The last occurrence that was not made, and why (`duplicate_post`, `daily_cap_reached`, `no_posting_slots`, `missed`, …).',
        properties: { reason: { type: 'string' }, message: { type: 'string' }, at: { type: 'string', format: 'date-time' } },
      },
      createdAt: { type: 'string', format: 'date-time' },
      notice: {
        type: 'object',
        readOnly: true,
        description:
          'Present on an active evergreen queue whose account has no posting slots: it is kept, but sends nothing until the account has `posting.slots` (PATCH /api/v1/accounts/{id}).',
        required: ['code', 'message', 'nextStep', 'connectionsUrl'],
        properties: {
          code: { const: 'no_posting_slots' },
          message: { type: 'string' },
          nextStep: { const: 'posting.slots', description: 'The account field that fixes it.' },
          connectionsUrl: { type: 'string', format: 'uri', description: 'Where the user sets the account\'s posting schedule on the web.' },
        },
      },
    },
  },
  RepeatRule: {
    type: 'object',
    required: ['every', 'unit'],
    properties: {
      every: { type: 'integer', minimum: 1, description: '1–365 days or 1–52 weeks.' },
      unit: { enum: ['day', 'week'] },
      until: { type: 'string', format: 'date-time', description: 'No post after this time.' },
      count: { type: 'integer', minimum: 1, maximum: 100, description: 'How many more posts, the original not counted.' },
      description: { type: 'string', readOnly: true },
    },
  },
  RecurrenceList: {
    type: 'object',
    required: ['object', 'recurrences'],
    properties: { object: { const: 'list' }, recurrences: { type: 'array', items: { $ref: 'Recurrence' } } },
  },
  RecurrenceDeleted: {
    type: 'object',
    required: ['object', 'id', 'deleted'],
    properties: { object: { const: 'recurrence_deleted' }, id: { type: 'string' }, deleted: { const: true } },
  },
  WebhookDeleted: {
    type: 'object',
    required: ['object', 'id', 'deleted'],
    properties: { object: { const: 'webhook_deleted' }, id: { type: 'string' }, deleted: { const: true } },
  },
  WebhookTest: {
    type: 'object',
    required: ['object', 'eventId', 'queued'],
    properties: { object: { const: 'webhook_test' }, eventId: { type: 'string' }, queued: { const: true } },
  },
  WebhookDeliveryList: {
    type: 'object',
    required: ['object', 'deliveries'],
    properties: {
      object: { const: 'list' },
      deliveries: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            object: { const: 'webhook_delivery' },
            id: { type: 'string' },
            eventId: { type: 'string' },
            type: { type: 'string' },
            attempt: { type: 'integer' },
            ok: { type: 'boolean' },
            final: { type: 'boolean', description: 'The attempt that ended this event: delivered, refused, or out of retries.' },
            status: { type: ['integer', 'null'] },
            latencyMs: { type: ['integer', 'null'] },
            error: { type: ['string', 'null'] },
            createdAt: { type: ['string', 'null'], format: 'date-time' },
          },
        },
      },
    },
  },
}
