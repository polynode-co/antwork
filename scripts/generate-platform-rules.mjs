#!/usr/bin/env node
/**
 * Copy the canonical platform rules into the agent-service tree.
 *
 * `src/lib/platforms/common/platform-rules.json` is the single source of truth
 * for what each platform accepts. The Python MCP server needs the same data,
 * but it cannot import it: the agent image's Docker build context is
 * `agent-service/` alone (terraform/app/build.tf → `docker build -f
 * agent-service/Dockerfile … agent-service`), so nothing outside that directory
 * is COPY-able.
 *
 * More importantly, the two Cloud Build triggers partition the repo — the agent
 * trigger fires on `agent-service/**` and the app trigger explicitly ignores it.
 * A single shared file at the repo root would rebuild the app and never rebuild
 * the agent, which is worse than the duplication it set out to remove: one
 * source of truth, and one service permanently serving stale rules.
 *
 * So the mirror is committed, and a commit that changes the rules touches both
 * paths and fires both triggers. `test_platform_rules_sync.py` fails the build
 * if someone edits the canonical file and forgets to run this.
 *
 * A second artifact goes to `agent-service/app/mcp/apps/_shared/`, for the same
 * reason one level deeper: the mcp-apps Docker stage copies `app/mcp/apps/`
 * alone (agent-service/Dockerfile), so the iframes cannot import the JSON
 * mirror sitting in `app/mcp/` above them. The post card needs `textLimits` to
 * draw its character meter, and a hand-copied table would be a third place the
 * limits live.
 *
 * Usage:
 *   node scripts/generate-platform-rules.mjs           # write the mirrors
 *   node scripts/generate-platform-rules.mjs --check   # exit 1 if it is stale
 *
 * Zero dependencies on purpose — it has to run in a bare `node:20` Cloud Build
 * step with no `npm ci`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const CANONICAL = join(repoRoot, 'src/lib/platforms/common/platform-rules.json')
const MIRROR = join(repoRoot, 'agent-service/app/mcp/platform_rules.json')
const APPS_LIMITS = join(
  repoRoot,
  'agent-service/app/mcp/apps/_shared/platform-text-limits.ts'
)
const APPS_MEDIA = join(
  repoRoot,
  'agent-service/app/mcp/apps/_shared/platform-media-rules.ts'
)
// The post card's local upload caps. Same reason as the two above: the iframe
// cannot reach the JSON, and a hand-copied 100 MB is exactly how its cap drifted
// from both the web's and what the transport can actually carry.
const APPS_UPLOAD = join(
  repoRoot,
  'agent-service/app/mcp/apps/_shared/upload-limits.ts'
)

const HEADER_NOTE =
  'GENERATED FILE — do not edit. Source: src/lib/platforms/common/platform-rules.json. ' +
  'Regenerate with `npm run platform-rules`.'

// Re-serialise rather than copying bytes so formatting can never be the thing
// that differs, and so the note is attached to the data itself — a Python
// reader of this file has no other way to learn it is generated.
const canonical = JSON.parse(readFileSync(CANONICAL, 'utf8'))

const limitEntries = Object.entries(canonical.textLimits || {})
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([platform, limit]) => `  ${platform}: ${limit},`)
  .join('\n')

// What a post needs attached before it can publish, derived exactly as
// `_derive_media_rules` in agent-service/app/mcp/platform_rules.py does it: a
// required image type means an image OR a video will do; a required video type
// alone means only a video will.
const mediaEntries = Object.entries(canonical.platforms || {})
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([platform, rule]) => {
    const types = rule.mediaTypes || {}
    const requires = types.image?.required
      ? 'media'
      : types.video?.required
        ? 'video'
        : null
    return (
      `  ${platform}: { displayName: ${JSON.stringify(rule.displayName)}, ` +
      `requires: ${JSON.stringify(requires)}, maxTotalItems: ${rule.maxTotalItems ?? 'null'} },`
    )
  })
  .join('\n')

const uploadLimits = canonical.uploadLimits || {}
const uploadEntries = ['imageBytes', 'videoPdfBytes', 'inlineBytes', 'urlFetchBytes']
  .map((key) => {
    if (!Number.isInteger(uploadLimits[key])) {
      console.error(`platform-rules.json: uploadLimits.${key} must be an integer byte count`)
      process.exit(1)
    }
    return `  ${key}: ${uploadLimits[key]},`
  })
  .join('\n')

const outputs = [
  {
    path: MIRROR,
    // Re-serialise rather than copying bytes so formatting can never be the
    // thing that differs, and so the note is attached to the data itself — a
    // Python reader of this file has no other way to learn it is generated.
    contents:
      JSON.stringify({ _generated: HEADER_NOTE, ...canonical }, null, 2) + '\n',
  },
  {
    path: APPS_LIMITS,
    contents:
      `/* ${HEADER_NOTE} */\n\n` +
      'export const PLATFORM_TEXT_LIMITS: Record<string, number> = {\n' +
      `${limitEntries}\n` +
      '};\n\n' +
      '/** The limit for a platform, or null when it has none we enforce. */\n' +
      'export function textLimitFor(platform: string): number | null {\n' +
      '  return PLATFORM_TEXT_LIMITS[platform] ?? null;\n' +
      '}\n',
  },
  {
    path: APPS_MEDIA,
    contents:
      `/* ${HEADER_NOTE} */\n\n` +
      'export interface PlatformMediaRule {\n' +
      '  displayName: string;\n' +
      '  /** "media": an image or a video; "video": only a video; null: optional. */\n' +
      '  requires: "media" | "video" | null;\n' +
      '  maxTotalItems: number | null;\n' +
      '}\n\n' +
      'export const PLATFORM_MEDIA_RULES: Record<string, PlatformMediaRule> = {\n' +
      `${mediaEntries}\n` +
      '};\n\n' +
      '/** Platforms that publish without any text. */\n' +
      `export const CAPTION_OPTIONAL: readonly string[] = ${JSON.stringify(canonical.captionOptional || [])};\n`,
  },
  {
    path: APPS_UPLOAD,
    contents:
      `/* ${HEADER_NOTE} */\n\n` +
      '/**\n' +
      ' * Upload ceilings in bytes. imageBytes / videoPdfBytes: what the media store\n' +
      ' * accepts. inlineBytes: the most a file sent base64 through an MCP tool call\n' +
      ' * can be (the transport body limit). urlFetchBytes: the server-side fetch of\n' +
      ' * a link, which holds the whole file in memory.\n' +
      ' */\n' +
      'export const UPLOAD_LIMITS = {\n' +
      `${uploadEntries}\n` +
      '} as const;\n',
  },
]

const check = process.argv.includes('--check')
const stale = outputs.filter((out) => {
  let actual = null
  try {
    actual = readFileSync(out.path, 'utf8')
  } catch {
    // Missing is stale.
  }
  return actual !== out.contents
})

if (stale.length === 0) {
  if (!check) console.log('platform rules mirrors already up to date')
  process.exit(0)
}

if (check) {
  console.error(
    `${stale.map((out) => out.path).join('\n')}\n` +
      'is stale. The canonical rules changed without regenerating the ' +
      'agent-service copies, which would deploy the two services with ' +
      'different rules.\n' +
      'Fix: npm run platform-rules && git add ' +
      outputs.map((out) => out.path.replace(repoRoot + '/', '')).join(' ')
  )
  process.exit(1)
}

for (const out of stale) {
  writeFileSync(out.path, out.contents, 'utf8')
  console.log(`wrote ${out.path}`)
}
