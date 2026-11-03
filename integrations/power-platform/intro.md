# Antwork

Antwork is a social media scheduler for one brand across LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads, Bluesky, Mastodon, Pinterest, Discord and Telegram. This connector lets your flows and agents save draft posts, add images and videos, and schedule or publish them on the accounts you connected in Antwork.

## Publisher: Polynode Technologies S.L.

## Prerequisites

- An Antwork account (https://antwork.io). The free plan works with up to two social accounts.
- At least one social account connected in Antwork.
- An Antwork API key with the scopes the actions need (see below).

## Supported Operations

### Create a draft post
Saves a draft for one social account. A draft is never published until you schedule or publish it. The answer says whether the draft was accepted and, if it can't publish yet, why (for example the text is over the platform's limit or the platform needs a video). Scope: `write`.

### Upload media from URL
Adds an image, video or PDF from a public link to the media library and returns its ID for the Media field of Create a draft post. It can also attach the file to existing posts. Scope: `media`.

### Schedule a post
Schedules a post for a time up to 30 days ahead, or for the account's next free posting slot with `next_slot`. Scope: `publish`.

### Publish a post now
Publishes a post right away. The post becomes public. On a post that failed, it retries. Scope: `publish`.

### Get a post
Gets one post with its status, the link to the published post and what it still needs before it can publish. Scope: `read`.

### List posts
Lists posts, newest first, by status, workspace or account, with paging. Scope: `read`.

### List workspaces / List social accounts
Lists your workspaces and connected social accounts. These also fill the dropdowns of the other actions. Scope: `read`.

## Obtaining Credentials

1. Sign in to Antwork at https://antwork.io.
2. Open Settings, then Developer, and create an API key.
3. Give it the `read`, `write`, `media` and `publish` scopes. Leave `publish` out if your flows should only prepare drafts for a person to review.
4. Copy the key (it starts with `ak_` and is shown once) and paste it in the API key field when you create the connection.

API key reference: https://antwork.io/docs/api/keys

## Getting Started

1. Create a connection with your API key.
2. Add **Create a draft post**, pick the workspace and account, and write the text.
3. Add **Schedule a post** with the post ID from the previous step and a time, or **Publish a post now**.

Example: when a new item is added to a SharePoint list of blog posts, create a LinkedIn draft from its title and link, and schedule it for the account's next free slot.

## Known Issues and Limitations

- Each draft belongs to one social account. To post the same idea on several accounts, add one Create a draft post action per account, each with copy written for that platform.
- Instagram, TikTok, YouTube and Pinterest need an image or video. Upload it with Upload media from URL first; a draft without it is saved, and the answer reports that media is required.
- TikTok posts need the account owner's audience and disclosure choices. Make those in the Antwork app; the publish action returns `tiktok_choices_needed` until they are set.
- On the free plan, X posts with a link are refused (`x_link_requires_paid`).
- Workspaces that require approval hold a scheduled or published post as `pending_approval` until a person approves it in Antwork.
- Rate limits are listed at https://antwork.io/docs/api. A limited request returns HTTP 429 with a Retry-After header.

## Frequently Asked Questions

### Where are the error codes explained?
Every refusal has a stable `error.code`. The list is at https://antwork.io/docs/api/errors.

### Can the connector write the posts for me?
No. Antwork stores, schedules and publishes posts; the text comes from you, your flow or your agent.

## Deployment Instructions

Use the files in this folder with the Power Platform Connectors CLI (`paconn create --api-def apiDefinition.swagger.json --api-prop apiProperties.json --icon icon.png`) to deploy the connector as a custom connector in your environment.
