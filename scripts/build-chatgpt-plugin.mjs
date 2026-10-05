#!/usr/bin/env node
/**
 * Build the ChatGPT plugin package (the ZIP OpenAI's dashboard now takes).
 *
 * OpenAI replaced the submission forms with an uploaded package: `plugin.json`
 * (identity, listing, review test cases, publication), `mcp.json` (the one MCP
 * server) and `assets/`. Tools are not in it; OpenAI scans them from the live
 * server, so their annotations live in `server.py`.
 *
 * The source is still `chatgpt-app-submission.json`: `app_info` and the test
 * cases there are what `test/unit/mcp-tool-catalogue-sync.test.ts` already
 * guards, and its `plugin` block holds the fields only the package has. This
 * script derives the package from it, so there is one copy of each test case.
 *
 * Usage:
 *   node scripts/build-chatgpt-plugin.mjs           # writes .tmp/antwork-chatgpt-plugin-<version>.zip
 *   node scripts/build-chatgpt-plugin.mjs --check   # validates only, exit 1 on a problem
 *
 * The limits below are the ones the submission guide states
 * (https://developers.openai.com/plugins/deploy/submission). The dashboard runs
 * its own checks on upload as well; these catch the cheap mistakes first,
 * like a Terms link that 404s because it says /term.
 *
 * Zero dependencies, like the other scripts here. Zipping uses the system `zip`.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = JSON.parse(readFileSync(join(repoRoot, 'chatgpt-app-submission.json'), 'utf8'))
const checkOnly = process.argv.includes('--check')
// --version=x.y.z overrides plugin.version for one build, e.g. a fallback when the dashboard
// refuses a version lower than an existing draft.
const versionArg = process.argv.find((a) => a.startsWith('--version='))

const { app_info: app, test_cases: positive, negative_test_cases: negative, plugin } = source

const manifest = {
  $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
  name: plugin.name,
  version: versionArg ? versionArg.slice('--version='.length) : plugin.version,
  description: app.description,
  author: { name: plugin.developerName, url: plugin.websiteURL },
  homepage: plugin.websiteURL,
  extensions: {
    'com.openai': {
      interface: {
        displayName: app.display_name,
        shortDescription: app.subtitle,
        longDescription: app.description,
        developerName: plugin.developerName,
        // `plugin.category` is the dashboard title the package takes. Without it, fall back to the
        // old submission's enum (PRODUCTIVITY -> Productivity).
        category: plugin.category || app.category.charAt(0) + app.category.slice(1).toLowerCase(),
        capabilities: [],
        websiteURL: plugin.websiteURL,
        supportURL: plugin.supportURL,
        privacyPolicyURL: plugin.privacyPolicyURL,
        termsOfServiceURL: plugin.termsOfServiceURL,
        defaultPrompt: plugin.defaultPrompt,
        brandColor: plugin.brandColor,
        brandColorDark: plugin.brandColor,
        logo: './assets/logo.png',
        composerIcon: './assets/logo.png',
        // logo is the ant on a cream tile (public/chatgpt-plugin-logo.png), readable on both
        // themes; logoDark is only needed if a logo without its own background comes back.
        ...(plugin.logoDark ? { logoDark: './assets/logo-dark.png', composerIconDark: './assets/logo-dark.png' } : {}),
      },
      review: {
        test_cases: {
          positive: positive.map((t) => ({
            description: t.description,
            prompt: t.user_prompt,
            tools_triggered: t.tools_triggered,
            expected_behavior: t.expected_output,
            ...(t.file_attachment_urls ? { file_attachment_urls: t.file_attachment_urls } : {}),
            ...(t.expected_output_url ? { expected_output_url: t.expected_output_url } : {}),
          })),
          negative: negative.map((t) => ({ description: t.description, prompt: t.user_prompt })),
        },
        demo_recording_url: plugin.demoRecordingURL,
        commerce: false,
      },
      publication: {
        countries: plugin.countries,
        release_notes: plugin.releaseNotes,
        translations: plugin.translations,
      },
    },
  },
}

const mcp = {
  $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
  mcpServers: { [plugin.mcpServerName]: { type: 'streamable-http', url: plugin.mcpServerURL } },
}

// ── Checks ──────────────────────────────────────────────────────────────────
const problems = []
const iface = manifest.extensions['com.openai'].interface
const maxLen = (label, value, max) => {
  if (typeof value !== 'string' || !value.trim()) problems.push(`${label} is empty`)
  else if (value.length > max) problems.push(`${label} is ${value.length} chars, max ${max}`)
}

if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(manifest.name) || manifest.name.length > 64) {
  problems.push(`name "${manifest.name}" must be lowercase letters, numbers and single hyphens, max 64`)
}
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) problems.push(`version "${manifest.version}" is not semver`)
maxLen('description', manifest.description, 4000)
maxLen('displayName', iface.displayName, 30)
maxLen('shortDescription', iface.shortDescription, 30)
maxLen('longDescription', iface.longDescription, 4000)
maxLen('developerName', iface.developerName, 80)
// An antwork.io URL must be a page this repo actually serves. 1.0.1 shipped
// Terms of Service as https://antwork.io/term, which 404s.
const PUBLIC_PAGES = join(repoRoot, 'src', 'app', '[locale]', '(public)')
for (const key of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
  const url = iface[key] || ''
  if (!/^https:\/\//.test(url)) {
    problems.push(`${key} must be an https URL`)
    continue
  }
  const { hostname, pathname } = new URL(url)
  if (hostname === 'antwork.io' && !existsSync(join(PUBLIC_PAGES, pathname.replace(/\/$/, ''), 'page.tsx'))) {
    problems.push(`${key} ${url} is not a page in src/app/[locale]/(public)`)
  }
}
if (iface.defaultPrompt.length > 3) problems.push('defaultPrompt has more than 3 entries')
iface.defaultPrompt.forEach((p, i) => maxLen(`defaultPrompt[${i}]`, p, 128))
if (!/^#[0-9A-Fa-f]{6}$/.test(iface.brandColor)) problems.push('brandColor must be #RRGGBB')

const review = manifest.extensions['com.openai'].review
if (review.test_cases.positive.length < 5) problems.push('review needs at least 5 positive test cases')
if (review.test_cases.negative.length < 3) problems.push('review needs at least 3 negative test cases')
review.test_cases.positive.forEach((t, i) => {
  maxLen(`positive[${i}].description`, t.description, 4000)
  for (const key of ['prompt', 'tools_triggered', 'expected_behavior']) {
    if (!t[key]) problems.push(`positive[${i}].${key} is required`)
  }
})
review.test_cases.negative.forEach((t, i) => {
  if (!t.description || !t.prompt) problems.push(`negative[${i}] needs a description and a prompt`)
})
if (!/^https:\/\//.test(review.demo_recording_url || '')) problems.push('demo_recording_url must be an https URL')

for (const [locale, t] of Object.entries(plugin.translations)) {
  maxLen(`translations.${locale}.subtitle`, t.subtitle, 30)
  maxLen(`translations.${locale}.description`, t.description, 4000)
}

const logoPath = join(repoRoot, plugin.logo)
const logoDarkPath = plugin.logoDark ? join(repoRoot, plugin.logoDark) : null
for (const [label, file] of [['logo', plugin.logo], ['logoDark', plugin.logoDark]]) {
  if (!file) continue
  const full = join(repoRoot, file)
  if (!existsSync(full)) {
    problems.push(`${label} ${file} does not exist`)
    continue
  }
  const png = readFileSync(full)
  const w = png.readUInt32BE(16)
  const h = png.readUInt32BE(20)
  if (w !== h || w < 48 || w > 4096) problems.push(`${label} must be square, 48-4096px; ${file} is ${w}x${h}`)
  if (png.length > 5 * 1024 * 1024) problems.push(`${label} is over 5 MiB`)
}

if (problems.length) {
  console.error(`ChatGPT plugin package has ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`)
  process.exit(1)
}
if (checkOnly) {
  console.log(`ChatGPT plugin package ${manifest.version}: OK`)
  process.exit(0)
}

// ── Build ───────────────────────────────────────────────────────────────────
const outDir = join(repoRoot, '.tmp', 'chatgpt-plugin')
const zipPath = join(repoRoot, '.tmp', `antwork-chatgpt-plugin-${manifest.version}.zip`)
rmSync(outDir, { recursive: true, force: true })
rmSync(zipPath, { force: true })
mkdirSync(join(outDir, 'assets'), { recursive: true })
writeFileSync(join(outDir, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`)
writeFileSync(join(outDir, 'mcp.json'), `${JSON.stringify(mcp, null, 2)}\n`)
copyFileSync(logoPath, join(outDir, 'assets', 'logo.png'))
if (logoDarkPath) copyFileSync(logoDarkPath, join(outDir, 'assets', 'logo-dark.png'))
execFileSync('zip', ['-r', '-X', '-q', zipPath, 'plugin.json', 'mcp.json', 'assets'], { cwd: outDir })
console.log(`Wrote ${zipPath}`)
