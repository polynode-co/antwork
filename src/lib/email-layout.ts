/**
 * The email design system: the "automate" language the app and marketing site
 * already use, rebuilt in the subset of HTML that mail clients render.
 *
 * Why a shell instead of per-email markup: before this, every email invented
 * its own design. The workspace invitation shipped a white card with a green
 * and a red button, the deletion confirmation used `#FFC700` — a gold from the
 * palette the product stopped using — and the welcome email was a `pre-line`
 * div. Nothing shared a colour, and each new email started from whichever one
 * got copied.
 *
 * Colours come from `surfaceColors` in `./colors`, so a palette change reaches
 * email without anyone remembering that email exists. The mail-client rules
 * that shape everything here:
 *
 *   - Tables for layout, not divs. Outlook's engine is Word.
 *   - Inline styles only. Gmail strips `<style>` on some clients, and no client
 *     is required to keep it.
 *   - No web fonts. Inter is the app's face, so the stack asks for it and falls
 *     through to the system UI face, which is what most mail clients show.
 *   - No media queries. Not every client keeps them (Gmail drops them for
 *     some accounts), so the layout is one column at every width: fluid up to
 *     640px, never two blocks side by side.
 *
 * PostHog's lifecycle workflows render from this same shell. They used to hold
 * hand-pasted copies of it, which is how the footer drifted: this file said
 * "© 2026 Antwork" while the live template said "Antwork". Their bodies now live
 * in `./emails/lifecycle/`, go through `emailBodyShell` below, and reach PostHog
 * via `npm run posthog-emails -- --apply`. Change a token here and the committed
 * artifact goes stale, which `npm test` fails on.
 */

import { surfaceColors } from './colors';

const {
  rule,
  ink,
  inkSoft,
  inkMuted,
  flame,
  danger,
} = surfaceColors;

/** Inter is the app's face; everything after it is a fallback that exists on a
 *  mail client without loading anything. */
const SANS =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
/** The wordmark's face on the site. Falls through to the same stack as SANS,
 *  so a client without it still gets the right weight and colour. */
const DISPLAY =
  "'IBM Plex Sans', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
/** The app sets mono meta labels in JetBrains Mono. Same idea, system-first. */
const MONO =
  "ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, 'Courier New', monospace";

const BODY_SIZE = '15px';
const LINE_HEIGHT = '1.65';

/**
 * How wide the message gets.
 *
 * 600px is the number everyone quotes, and it is a floor rather than a limit —
 * it dates from Outlook's reading pane on a 1024px screen. 640 is comfortable
 * in every modern client and still fits Gmail's and Outlook's preview panes
 * without a horizontal scrollbar. Past about 700 it stops fitting those, and
 * the line length gets long enough to hurt reading anyway.
 */
const CONTENT_WIDTH = 640;

/**
 * The space either side of the copy. The message used to sit 16px inside the
 * screen and then 32px inside itself, which left a 375px phone a column of
 * about 280px. The width is fluid now (`max-width`, not a fixed 640 that Gmail
 * shrinks to fit), so one 24px gutter is all the frame there is.
 */
const GUTTER = 24;

/**
 * The button's flame: the accent one step darker, so white on it passes AA.
 * The same colour the lifecycle emails use for links (`LINK_COLOR`).
 */
export const ACTION = '#C2410C';

/**
 * The ground an email sits on. Pure white, deliberately not `paper`.
 *
 * `paper` (#FDFCF9) is the app's page ground and it is right there, on a screen
 * that shows nothing else next to it. An inbox is the opposite: the message is
 * framed by the client's own white chrome, and an off-white panel butted up
 * against that reads as a rendering fault rather than a warm ground.
 *
 * Insets, the footer and the PostHog editor's own body are white too (Iker,
 * 2026-10-14: "just plain white"). Panels and the footer are set apart by
 * their hairline rules, not by a tint.
 */
const GROUND = '#FFFFFF';

/** A panel's fill in the v2 emails: the cream the designs set data on (#FAF8F3). */
const PANEL = '#FAF8F3';

/**
 * Escape a value that came from a user before it goes into email HTML.
 *
 * The inline emails this replaces interpolated names, workspace titles and
 * platform handles straight into the markup. An email is not a page — there is
 * no script to run — but an apostrophe in a workspace name closing a `style`
 * attribute is enough to break the layout of the message someone receives.
 */
export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Body copy. Pass HTML — call `escapeHtml` on anything a user typed. */
export function emailText(html: string, opts: { last?: boolean } = {}): string {
  return `<p style="margin:0 0 ${opts.last ? '0' : '18px'};font-family:${SANS};font-size:${BODY_SIZE};line-height:${LINE_HEIGHT};color:${inkSoft};">${html}</p>`;
}

/**
 * A full-width picture, linked when `href` is given. Host it at
 * `antwork.io/email/` at twice the shown width so it stays sharp; `width` is
 * the size it is shown at, and `alt` carries the message for clients that
 * block images.
 */
export function emailImage(src: string, alt: string, opts: { width?: number; href?: string } = {}): string {
  const width = opts.width ?? 576;
  const img = `<img src="${src}" alt="${escapeHtml(alt)}" width="${width}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;" />`;
  const inner = opts.href ? `<a href="${opts.href}" style="text-decoration:none;">${img}</a>` : img;
  return `<div style="margin:0 0 24px;">${inner}</div>`;
}

/**
 * The small flame line above a notice's title ("Your post · LinkedIn").
 * Sentence case, no tracking: letter-spaced capitals took two lines on a phone
 * and said less than the heading under them.
 */
export function emailEyebrow(text: string): string {
  return `<p style="margin:0 0 8px;font-family:${SANS};font-size:13px;line-height:1.4;font-weight:600;color:${ACTION};">${text}</p>`;
}

/**
 * Every hero in `public/email/heroes/`, with the first 8 hex of its SHA-256.
 *
 * The hash goes on the URL (`?v=`) because Gmail fetches an image once through
 * its proxy and keeps serving that copy: a redrawn PNG at the same URL went on
 * showing the old picture (the trial-ending calendar kept a dated page after
 * #109 drew it undated). `email-layout.test.ts` fails when a file and its hash
 * disagree, so a redraw gets a new URL.
 */
export const HERO_VERSIONS = {
  'black-friday-last-day': '38b8cbe8',
  'black-friday': 'f52e82a7',
  'changes-requested': 'cbdf8523',
  'connect-abandoned': 'fb182d27',
  'connection-expiring': '7af2f0f3',
  'data-deletion-done': '6254b0f6',
  'data-deletion-verify': '61bdf136',
  'facebook-no-pages': '6a703570',
  'first-post-live': 'f5aa924e',
  'founding-offer-ending': '48b56982',
  'grace-ended': 'd50b027e',
  'grace-ending-today': '53ecd639',
  'grace-ending': '08700619',
  'holiday-deadline-en': 'f1af4b9d',
  'holiday-deadline-es': '25b9daf4',
  'holiday-sale': 'e81042a8',
  'media-upload-missed': 'edc144f1',
  'post-approved': 'dd7a6c19',
  'publish-failed': 'ffcf6c9f',
  'routine-missed': '81c2724b',
  'sign-in': '78d8b799',
  'trial-ended': 'b9c13af2',
  'trial-ending-update': 'c31afa8d',
  'trial-ending': '33b45d5c',
  'workspace-invite': '15523981',
} as const;

export type HeroName = keyof typeof HERO_VERSIONS;

/**
 * A hero for a `system` or `personal` email, by file name in `public/email/heroes/`.
 *
 * Draw no figure that the email fills per reader (a date, a count, a plan, an
 * account): the picture is the same for everyone, so it is wrong for most of
 * them. The copy carries the data.
 */
export function emailHero(name: HeroName, alt: string): { src: string; alt: string } {
  return { src: `https://antwork.io/email/heroes/${name}.png?v=${HERO_VERSIONS[name]}`, alt };
}

/** The one heading an email gets. Emails are short; a hierarchy is noise. */
export function emailHeading(text: string): string {
  return `<h1 style="margin:0 0 18px;font-family:${SANS};font-size:22px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${ink};">${text}</h1>`;
}

/**
 * The small label for meta text: section captions, footer lines, panel titles.
 *
 * It was the app's mono, uppercase, wide-tracked label. On a phone that wrapped
 * a three-word caption onto two lines and read as decoration; a plain
 * semibold line says the same in half the room (Iker, 2026-12-15).
 */
export function emailMonoLabel(text: string, color: string = inkMuted): string {
  return `<span style="font-family:${SANS};font-size:13px;line-height:1.4;font-weight:600;color:${color};">${text}</span>`;
}

/**
 * The one action an email asks for: a full-width flame block, white label,
 * nothing beside it.
 *
 * Full width because a phone is where most of these are read, and a button
 * that fills the column is the thing the thumb finds. Flame rather than ink:
 * Gmail's dark mode turns an ink block into a pale grey box that reads as
 * disabled, while a saturated colour survives the inversion. `ACTION` is the
 * darker flame, so white text on it passes AA (5.2:1).
 *
 * A table, not a styled `<a>`: Outlook ignores padding on an anchor, which
 * collapses the button to underlined text.
 */
export function emailButton(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin:8px 0 16px;">
  <tr>
    <td align="center" bgcolor="${ACTION}" style="background-color:${ACTION};border-radius:6px;">
      <a href="${escapeHtml(href)}" style="display:block;padding:15px 20px;font-family:${SANS};font-size:16px;line-height:20px;font-weight:600;color:#FFFFFF;text-align:center;text-decoration:none;">${label}</a>
    </td>
  </tr>
</table>`;
}

/**
 * The other way out, when an email has one: a quiet centred text link under
 * the button, never a second button beside it.
 */
export function emailButtonSecondary(href: string, label: string): string {
  return `<p style="margin:0 0 24px;text-align:center;font-family:${SANS};font-size:14px;line-height:1.5;"><a href="${escapeHtml(href)}" style="color:${inkSoft};text-decoration:underline;">${label}</a></p>`;
}

/**
 * The inset the app uses for readouts and table headers: white ground,
 * hairline rule, no radius.
 */
export function emailPanel(innerHtml: string, opts: { label?: string } = {}): string {
  const label = opts.label
    ? `<div style="margin:0 0 12px;">${emailMonoLabel(opts.label)}</div>`
    : '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;">
  <tr>
    <td bgcolor="${PANEL}" style="background-color:${PANEL};border:1px solid ${rule};border-radius:8px;padding:16px 18px;">${label}${innerHtml}</td>
  </tr>
</table>`;
}

/** One `label: value` line inside a panel. */
export function emailMetaRow(label: string, value: string): string {
  return `<p style="margin:0 0 8px;font-family:${SANS};font-size:13px;line-height:1.5;color:${inkSoft};"><span style="color:${inkMuted};">${label}</span> <span style="color:${ink};font-weight:500;">${value}</span></p>`;
}

/** Monospaced literal: a prompt to paste, a confirmation code, a command. */
export function emailCode(text: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;">
  <tr>
    <td bgcolor="${GROUND}" style="background-color:${GROUND};border:1px solid ${rule};border-left:2px solid ${flame};padding:16px 18px;font-family:${MONO};font-size:13px;line-height:1.5;color:${ink};word-break:break-word;">${text}</td>
  </tr>
</table>`;
}

/** A line that must be read before acting. Flame rule, never a coloured box. */
export function emailNotice(html: string, opts: { tone?: 'flame' | 'danger' } = {}): string {
  const edge = opts.tone === 'danger' ? danger : flame;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;">
  <tr>
    <td style="border-left:2px solid ${edge};padding:2px 0 2px 16px;font-family:${SANS};font-size:13px;line-height:1.6;color:${inkSoft};">${html}</td>
  </tr>
</table>`;
}

/**
 * The button, then the quiet second option under it. Stacked, never side by
 * side: two actions on one line competed, and squeezed into a phone's width.
 */
export function emailButtonPair(primary: string, secondary: string): string {
  return `${primary}\n${secondary}`;
}

/**
 * Iker's profiles, shown as small marks under the sign-off. One muted gray, not
 * the brand colours: three coloured logos made the signature the loudest thing
 * in the email (Iker, 2026-10-14). `public/email/social/` holds monochrome
 * versions of the real marks (LinkedIn's "in" is a cut-out), 64px served at
 * 16px for retina; SVG is not an option in email.
 */
const SIGNATURE_PROFILES = [
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/ikgonzal', icon: 'linkedin' },
  { label: 'X', href: 'https://x.com/ikerbuilds', icon: 'x' },
  { label: 'GitHub', href: 'https://github.com/iker-gonzalez', icon: 'github' },
] as const;

function signatureProfiles(): string {
  return SIGNATURE_PROFILES.map(
    (p) =>
      `<a href="${p.href}" style="text-decoration:none;margin-right:10px;"><img src="https://antwork.io/email/social/${p.icon}.png" alt="${p.label}" width="16" height="16" style="display:inline-block;width:16px;height:16px;border:0;vertical-align:middle;" /></a>`
  ).join('');
}

/**
 * The sign-off. Every user-facing email is from a person, so it ends the way that
 * person's own Gmail signature does: round photo, name, role, profiles.
 *
 * `iker-avatar.png` is a 192px circle with transparent corners, not a square photo
 * rounded with `border-radius`: Outlook ignores border-radius, and the PNG stays
 * round in every client. It is square (1:1), so no client can distort it.
 */
export function emailSignature(locale: 'en' | 'es' = 'en'): string {
  const role = signatureRole(locale);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0;">
  <tr>
    <td width="48" valign="middle" style="padding-right:14px;">
      <img src="https://antwork.io/iker-avatar.png" alt="Iker González" width="48" height="48" style="display:block;width:48px;height:48px;border:0;" />
    </td>
    <td valign="middle" style="padding-left:14px;border-left:1px solid ${rule};font-family:${SANS};font-size:13px;line-height:1.45;color:${ink};">
      <strong style="font-family:${DISPLAY};font-size:14px;font-weight:600;">Iker González</strong><br />
      <span style="color:${inkMuted};">${role} <a href="https://antwork.io" style="color:${inkMuted};text-decoration:none;">antwork</a></span>
      <div style="margin-top:8px;line-height:16px;">${signatureProfiles()}</div>
    </td>
  </tr>
</table>`;
}

/** "Founder @" / "Fundador @", followed by the antwork link. */
function signatureRole(locale: 'en' | 'es'): string {
  return locale === 'es' ? 'Fundador @' : 'Founder @';
}

/** The plain-text twin of {@link emailSignature}, for every email's text part. */
export function emailSignatureText(locale: 'en' | 'es' = 'en'): string {
  return [
    'Iker González',
    `${signatureRole(locale)} antwork (https://antwork.io)`,
    ...SIGNATURE_PROFILES.map((p) => `${p.label}: ${p.href}`),
  ].join('\n');
}

export interface EmailShellOptions {
  /** The line clients show after the subject. Never leave it to chance —
   *  without one, Gmail previews whatever the first words of the body are. */
  preheader: string;
  /** The email itself, built from the helpers above. */
  body: string;
  /** Replaces the default footer line. Legal or unsubscribe copy goes here. */
  footer?: string;
  /**
   * Appends an unsubscribe link to the default footer line. Required on
   * marketing email: a PostHog broadcast does not add one for you, the
   * message has to carry `{{ unsubscribe_url }}` itself.
   */
  unsubscribe?: { href: string; label: string };
  /** One line above the copyright saying why this reader got the email. */
  reason?: string;
  /**
   * What the copyright line says instead of the current year.
   *
   * Resend renders at send time, so the default is always right for it. PostHog
   * stores rendered HTML until someone pushes a new copy, so a literal year
   * there would go stale on 1 January and fail the sync check on a day nobody
   * changed anything. The lifecycle modules pass a Liquid expression, which
   * PostHog evaluates per send.
   */
  year?: string | number;
  /**
   * Which of the two voices this is (antwork.pen, "Emails v2 · Map", 2026-11-12).
   *
   * - `system` (default): a notice from Antwork. Black band with the white logo,
   *   an optional `hero` drawn for this message, then the body.
   * - `personal`: a note from Iker. No band, so it reads like an email a person
   *   wrote; the body ends with the signature. A `hero` still opens it when the
   *   note announces something worth a picture (an offer, a deadline).
   * - `client`: sent on behalf of a workspace to its client. The workspace's
   *   mark and name lead; Antwork is a small credit in the footer.
   */
  kind?: 'system' | 'personal' | 'client';
  /** The picture under the band (`system`) or at the top (`personal`), 1280×480 at `antwork.io/email/heroes/`. */
  hero?: { src: string; alt: string };
  /** The workspace that sends a `client` email. */
  brand?: { name: string; color?: string };
  /** The human line at the top of a `system` footer ("Stuck? Reply…"). */
  human?: string;
}

/**
 * The header banner: a week of scheduled posts with the wordmark and Anty, the
 * "C · Paper calendar" frame in antwork.pen, exported at 2x (1280×400). One
 * image because mail clients drop the CSS a layered header would need. Its alt
 * is styled like the old text wordmark, so a client that blocks images still
 * shows "Antwork" in the header's place.
 */
const HEADER_SRC = 'https://antwork.io/email/logo-white.png';
/** The band behind the white logo: the app's ink. */
const BAND = '#1A1A1A';

/** The band, picture or workspace mark that opens the message, by `kind`. */
function shellHeader(kind: EmailShellOptions['kind'], hero: EmailShellOptions['hero'], brand: EmailShellOptions['brand']): string {
  if (kind === 'client') {
    const name = brand?.name ?? 'Antwork';
    const color = brand?.color ?? BAND;
    return `              <tr>
                <td style="padding:24px ${GUTTER}px 0;">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                    <td width="32" height="32" align="center" bgcolor="${color}" style="width:32px;height:32px;background-color:${color};border-radius:7px;font-family:${SANS};font-size:15px;font-weight:700;color:#FFFFFF;">${escapeHtml(name.charAt(0).toUpperCase())}</td>
                    <td style="padding-left:10px;font-family:${SANS};font-size:15px;font-weight:700;color:${ink};">${escapeHtml(name)}</td>
                  </tr></table>
                </td>
              </tr>
`;
  }
  const band = kind === 'personal' ? '' : `              <tr>
                <td align="center" bgcolor="${BAND}" style="background-color:${BAND};padding:16px 0;line-height:0;font-size:0;">
                  <a href="https://antwork.io" style="text-decoration:none;">
                    <img src="${HEADER_SRC}" alt="Antwork" width="94" height="26" style="display:inline-block;width:94px;height:26px;border:0;font-family:${DISPLAY};font-size:18px;font-weight:700;line-height:26px;color:#FFFFFF;" />
                  </a>
                </td>
              </tr>
`;
  const picture = hero
    ? `              <tr>
                <td style="padding:0;line-height:0;font-size:0;">
                  <img src="${hero.src}" alt="${escapeHtml(hero.alt)}" width="${CONTENT_WIDTH}" style="display:block;width:100%;max-width:${CONTENT_WIDTH}px;height:auto;border:0;" />
                </td>
              </tr>
`
    : '';
  return band + picture;
}

/**
 * The shell's markup, without the document around it.
 *
 * One continuous `paper` ground rather than a card floating on `shell`: the
 * cream frame read as a border the message was trapped inside, and it fought
 * with every client that paints its own background behind an email. What gives
 * the layout its structure is the banner at the top and the hairline rule above
 * the footer, not an outline around the whole thing.
 *
 * This is the half the two senders share. `emailShell` wraps it in `<html>` for
 * Resend. `./emails/lifecycle/` pushes it to PostHog as-is, because a PostHog
 * email template is one Unlayer `html` block holding the whole message and
 * Unlayer supplies the document itself — a second `<!DOCTYPE>` inside that block
 * would be markup in the middle of a page.
 */
export function emailBodyShell({
  preheader,
  body,
  footer,
  unsubscribe,
  reason,
  year,
  kind = 'system',
  hero,
  brand,
  human,
}: EmailShellOptions): string {
  const yearLabel = year ?? new Date().getFullYear();
  const dot = `<span style="font-family:${SANS};font-size:12px;color:${inkMuted};">·</span>`;
  const footerLink = (href: string, label: string) =>
    `<a href="${href}" style="font-family:${SANS};font-size:12px;color:${inkMuted};text-decoration:underline;">${escapeHtml(label)}</a>`;
  const reasonHtml = reason
    ? `<p style="margin:0 0 6px;font-family:${SANS};font-size:12px;line-height:1.5;color:${inkMuted};">${reason}</p>`
    : '';
  const humanHtml = human
    ? `<p style="margin:0 0 8px;font-family:${SANS};font-size:12.5px;line-height:1.5;color:${inkSoft};">${human}</p>`
    : '';
  const credit =
    kind === 'client'
      ? `<p style="margin:0 0 6px;font-family:${SANS};font-size:11.5px;line-height:1.5;color:${inkMuted};">Sent with <a href="https://antwork.io" style="color:${inkMuted};">Antwork</a></p>`
      : '';
  const headerHtml = shellHeader(kind, hero, brand);
  const footerHtml =
    humanHtml +
    reasonHtml +
    credit +
    (footer ??
    [
      `<span style="font-family:${SANS};font-size:12px;color:${inkMuted};">© ${yearLabel} Antwork</span>`,
      footerLink('https://antwork.io', 'antwork.io'),
      // The href is not escaped: it is a Liquid tag PostHog fills per recipient.
      ...(unsubscribe ? [footerLink(unsubscribe.href, unsubscribe.label)] : []),
    ].join(` ${dot} `));

  return `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${GROUND};">${escapeHtml(preheader)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${GROUND}" style="background-color:${GROUND};width:100%;">
  <tr>
    <td align="center" style="padding:16px 0;">
      <!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${CONTENT_WIDTH}"><tr><td><![endif]-->
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;max-width:${CONTENT_WIDTH}px;">
        <tr>
          <td bgcolor="${GROUND}" style="background-color:${GROUND};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
${headerHtml}
              <tr>
                <td style="padding:${kind === 'personal' ? `28px ${GUTTER}px 8px` : `28px ${GUTTER}px`};">${body}</td>
              </tr>
              <tr>
                <td bgcolor="${GROUND}" style="background-color:${GROUND};border-top:1px solid ${rule};padding:16px ${GUTTER}px;">${footerHtml}</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr>
</table>`;
}

/**
 * Wrap a body in the brand shell, as a whole document, for Resend.
 */
export function emailShell(options: EmailShellOptions): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<meta name="color-scheme" content="light" />
<meta name="supported-color-schemes" content="light" />
<meta name="x-apple-disable-message-reformatting" />
</head>
<body style="margin:0;padding:0;background-color:${GROUND};-webkit-text-size-adjust:100%;">
${emailBodyShell(options)}
</body>
</html>`;
}
