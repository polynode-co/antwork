import { emailBodyShell } from '../../email-layout'

/**
 * The year the footer shows, as Liquid rather than a number.
 *
 * Resend renders at send time so it can use the real year. PostHog renders
 * once, when someone pushes, and then stores the result — so a literal year
 * would be wrong from 1 January until the next push, and the sync check would
 * report drift on a day nobody touched anything. PostHog evaluates Liquid per
 * send, so this stays correct on its own.
 */
const LIQUID_YEAR = '{{ "now" | date: "%Y" }}'

/** Render a lifecycle body in the shared shell, without the document wrapper. */
export function lifecycleHtml(preheader: string, body: string): string {
  return emailBodyShell({ preheader, body, year: LIQUID_YEAR })
}

/**
 * Liquid that turns a stored platform slug into the name people use for it.
 *
 * `platform` arrives on the event as the slug the app stores (`linkedin`,
 * `tiktok`), and an email that says "Your linkedin connection" reads as broken.
 * There is no Liquid capitalize that gets `TikTok` or `X` right, so this is a
 * replace chain. It appears three times in the one email that needs it —
 * subject, sentence, button — which is exactly the kind of repetition that was
 * unmaintainable while it lived in a textarea.
 */
export const LIQUID_PLATFORM_NAME = [
  "{{ event.properties.platform",
  "| replace: 'linkedin', 'LinkedIn'",
  "| replace: 'tiktok', 'TikTok'",
  "| replace: 'youtube', 'YouTube'",
  "| replace: 'instagram', 'Instagram'",
  "| replace: 'threads', 'Threads'",
  "| replace: 'facebook', 'Facebook'",
  "| replace: 'pinterest', 'Pinterest'",
  "| replace: 'x', 'X' }}",
].join(' ')

/**
 * The recipient's first name, or "there".
 *
 * Reads `displayName`, which is what the browser `identify` in
 * `auth-context.tsx` sets. The server paths set `name` instead, so an account
 * that never opened the web app falls through to the default. That is a real
 * gap in the person schema, not something to paper over here with a second
 * lookup — fix it where the property is written.
 */
export const LIQUID_FIRST_NAME =
  "{{ person.properties.displayName | split: ' ' | first | default: 'there' }}"
