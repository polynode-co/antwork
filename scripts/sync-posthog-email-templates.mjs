#!/usr/bin/env node
/**
 * Compare the lifecycle emails this repo owns against what PostHog is storing.
 *
 * PostHog sends the five lifecycle emails, and for a long time it also owned
 * their markup: the shell from `src/lib/email-layout.ts` was pasted by hand into
 * each Unlayer design. That is exactly how it drifted — this repo rendered
 * "© 2026 Antwork" in the footer while the live templates said "Antwork" — and
 * nothing anywhere could see it, because one half was in git and the other was
 * in a textarea.
 *
 * So the copy moved into `src/lib/emails/lifecycle/`, renders through the same
 * shell as every Resend email, and lands in `config/posthog/email-templates.json`.
 * This script is the half that reaches across: it reads what PostHog actually
 * stores and reports where the two disagree.
 *
 * Usage:
 *   node scripts/sync-posthog-email-templates.mjs           # --check
 *   node scripts/sync-posthog-email-templates.mjs --check   # exit 1 on drift
 *   node scripts/sync-posthog-email-templates.mjs --verbose  # print the diff
 *
 * Environment:
 *   POSTHOG_PERSONAL_API_KEY   required, needs the `hog_flow:read` scope
 *   POSTHOG_PROJECT_ID         the PostHog project to read
 *   POSTHOG_HOST               defaults to https://eu.posthog.com
 *
 * A note on what it checks. A PostHog workflow does NOT reference a library
 * template — its `function_email` step stores the whole message inline, and that
 * inline copy is what goes out. So a `hog_flow_action` target is the one that
 * matters, and a `messaging_template` target is only the thing new steps get
 * cloned from. The four activation emails still point at their library copies
 * and their workflow copies have drifted from them (the milestone workflow
 * greets by name, its library template does not); reconciling those against the
 * workflow steps is the next job, and this script is what will show you the
 * difference.
 *
 * There is deliberately no `--apply`. Writing a template means writing an
 * Unlayer design AND the HTML PostHog renders from it, and the two must not
 * disagree — a hand-rolled PATCH that sets one and not the other would ship a
 * template whose stored source and sent message differ, which is a worse version
 * of the problem this script exists to catch. The PostHog MCP's
 * `workflows-patch-email-template` and `workflows-patch-action-email` validate
 * the design and re-render it server-side, so that is the write path. This
 * script tells you what to push; those tools push it.
 *
 * Zero dependencies on purpose, same as `generate-platform-rules.mjs`: it has to
 * run in a bare `node:20` step with no `npm ci`.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const ARTIFACT = join(repoRoot, 'config/posthog/email-templates.json')

const HOST = (process.env.POSTHOG_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
const PROJECT = process.env.POSTHOG_PROJECT_ID
const KEY = process.env.POSTHOG_PERSONAL_API_KEY

const verbose = process.argv.includes('--verbose')

if (!KEY) {
  console.error(
    'POSTHOG_PERSONAL_API_KEY is not set. Create a personal API key with the\n' +
      '`hog_flow:read` scope at ' +
      `${HOST}/settings/user-api-keys`
  )
  process.exit(2)
}

async function get(path) {
  const res = await fetch(`${HOST}/api/projects/${PROJECT}${path}`, {
    headers: { Authorization: `Bearer ${KEY}` },
  })
  if (!res.ok) {
    throw new Error(`GET ${path} → ${res.status} ${res.statusText}`)
  }
  return res.json()
}

/**
 * Pull the one `html` content block out of an Unlayer design.
 *
 * Every one of these emails is a single block holding the whole message — that
 * is what makes the repo able to own them at all. A design with none, or with
 * several, is someone having edited it in the visual builder, which is worth
 * saying out loud rather than silently comparing the wrong thing.
 */
function htmlBlocks(design) {
  const blocks = []
  for (const row of design?.body?.rows ?? []) {
    for (const column of row.columns ?? []) {
      for (const content of column.contents ?? []) {
        if (content.type === 'html') blocks.push(content.values?.html ?? '')
      }
    }
  }
  return blocks
}

async function liveTemplate(target) {
  // Drafted in this repo and not yet given a home in PostHog. Nothing to
  // compare against, and not drift: the email is doing exactly what its target
  // says it is.
  if (target.kind === 'unpublished') return null

  // A workflow step, not the library template of the same name. The step holds
  // its own copy of the message and that copy is what goes out; the library
  // entry is what you clone from when building a step. Checking the library and
  // calling it done is how the two drifted in the first place.
  if (target.kind === 'messaging_template') {
    const body = await get(`/messaging_templates/${target.id}/`)
    const email = body?.content?.email ?? {}
    return { design: email.design, subject: email.subject, text: email.text }
  }

  const flow = await get(`/hog_flows/${target.id}/`)
  // The published graph, not any staged draft: a draft is what someone is still
  // editing, and reporting against it would say the repo matches an email that
  // is not being sent yet.
  const action = (flow.actions ?? []).find((a) => a.id === target.actionId)
  if (!action) {
    throw new Error(
      `workflow ${target.id} has no action "${target.actionId}" — it was renamed or removed`
    )
  }
  const value = action?.config?.inputs?.email?.value ?? {}
  return {
    design: value.design,
    subject: value.subject,
    text: value.text,
    preheader: value.preheader,
  }
}

function compare(expected, live) {
  const problems = []

  const blocks = htmlBlocks(live.design)
  if (blocks.length !== 1) {
    problems.push(
      `design holds ${blocks.length} html blocks, expected exactly 1 — it was edited in the visual builder`
    )
  } else if (blocks[0] !== expected.html) {
    problems.push('html differs')
  }

  if (live.subject !== expected.subject) problems.push('subject differs')
  if (live.text !== expected.text) problems.push('text differs')
  // Only the inline workflow email stores a preheader of its own; a library
  // template carries it inside the html block, where it is already compared.
  if (live.preheader !== undefined && live.preheader !== expected.preheader) {
    problems.push('preheader differs')
  }

  return problems
}

function show(label, expected, actual) {
  console.log(`\n    ── ${label} ──`)
  console.log(`    repo:    ${JSON.stringify(expected).slice(0, 400)}`)
  console.log(`    posthog: ${JSON.stringify(actual).slice(0, 400)}`)
}

const artifact = JSON.parse(readFileSync(ARTIFACT, 'utf8'))

let drifted = 0
let unpublished = 0
for (const expected of artifact.templates) {
  let live
  try {
    live = await liveTemplate(expected.target)
  } catch (error) {
    console.error(`✖ ${expected.key}: ${error.message}`)
    drifted += 1
    continue
  }

  if (live === null) {
    unpublished += 1
    console.log(`○ ${expected.key} — drafted here, not in PostHog yet`)
    continue
  }

  const problems = compare(expected, live)
  if (problems.length === 0) {
    console.log(`✔ ${expected.key}`)
    continue
  }

  drifted += 1
  console.log(`✖ ${expected.key} — ${problems.join(', ')}`)
  if (verbose) {
    const blocks = htmlBlocks(live.design)
    if (problems.includes('html differs')) show('html', expected.html, blocks[0])
    if (problems.includes('subject differs')) show('subject', expected.subject, live.subject)
    if (problems.includes('text differs')) show('text', expected.text, live.text)
  }
}

if (drifted > 0) {
  console.error(
    `\n${drifted} of ${artifact.templates.length} lifecycle emails differ from this repo.\n` +
      'Push the repo version with the PostHog MCP:\n' +
      '  workflows-patch-action-email    for a hog_flow_action target (this is what sends)\n' +
      '  workflows-patch-email-template  for a messaging_template target (the library copy)\n' +
      'Both validate the design and re-render the HTML server-side, which a raw\n' +
      'PATCH from here would not. On an active workflow the first stages a draft,\n' +
      'so follow it with workflows-publish or nothing reaches anyone.'
  )
  process.exit(1)
}

const checked = artifact.templates.length - unpublished
console.log(
  `\nAll ${checked} published lifecycle emails match this repo.` +
    (unpublished > 0 ? ` ${unpublished} drafted here and not in PostHog yet.` : '')
)
