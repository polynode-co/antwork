import { CAPTION_OPTIONAL, PLATFORM_MEDIA_RULES } from "./platform-media-rules";
import { textLimitFor } from "./platform-text-limits";
import { isKnownNonVideo } from "./publish-blocker";

/**
 * The checks behind the post card's status line (`post-status.ts`): what
 * stands between this post and sending it.
 *
 * Built from the same rule tables as `publishBlocker`, and every `bad` here is
 * one `publishBlocker` also refuses (plus a broken connection, which the
 * server refuses at publish time). Nothing is claimed that the payload does
 * not carry: no image dimensions, no token expiry date, because neither
 * reaches the iframe.
 */
export type CheckState = "ok" | "warn" | "bad";

export interface PostCheck {
  key: "chars" | "media" | "settings" | "account";
  state: CheckState;
  /** The check as a clause, e.g. "227 / 3,000 characters". */
  title: string;
  /** Why, when it is not ok; the red status line shows the first one. */
  sub?: string;
  /** A compact form, e.g. "227/3,000". */
  short: string;
  /** For the characters check: the bar under the title. */
  meter?: { used: number; limit: number };
}

export interface PostCheckInput {
  platform: string;
  text: string;
  mediaUrls: string[];
  settings: Record<string, unknown>;
  /** Absent when the payload carries no account; the check is then omitted. */
  tokenHealthStatus?: string;
}

const VIDEO_RE = /\.(mp4|webm|mov|m4v)(\?|$)/i;
const PDF_RE = /\.pdf(\?|$)/i;

function mediaNoun(urls: string[]): string {
  const videos = urls.filter((u) => VIDEO_RE.test(u)).length;
  const pdfs = urls.filter((u) => PDF_RE.test(u)).length;
  const images = urls.length - videos - pdfs;
  const parts: string[] = [];
  if (images) parts.push(`${images} image${images === 1 ? "" : "s"}`);
  if (videos) parts.push(`${videos} video${videos === 1 ? "" : "s"}`);
  if (pdfs) parts.push(`${pdfs} PDF${pdfs === 1 ? "" : "s"}`);
  return parts.join(", ");
}

export function postChecks(input: PostCheckInput): PostCheck[] {
  const p = (input.platform || "").toLowerCase();
  const rule = PLATFORM_MEDIA_RULES[p];
  const name = rule?.displayName || input.platform;
  const checks: PostCheck[] = [];

  // Characters. Code points, as publishBlocker counts them.
  const used = [...input.text].length;
  const limit = textLimitFor(p);
  const fmt = (n: number) => n.toLocaleString("en-US");
  if (!input.text.trim() && !CAPTION_OPTIONAL.includes(p)) {
    checks.push({ key: "chars", state: "bad", title: "No text yet", sub: `${name} needs some text.`, short: "No text" });
  } else if (limit) {
    const over = used > limit;
    // X weighs characters (a link counts 23), so its count is the server's
    // call. Over the raw limit is a warning there, a refusal everywhere else.
    const state: CheckState = over ? (p === "x" ? "warn" : "bad") : "ok";
    checks.push({
      key: "chars",
      state,
      title: `${fmt(used)} / ${fmt(limit)} characters`,
      sub: over
        ? p === "x"
          ? "X counts links as 23; it checks the final length."
          : `Over ${name}'s limit by ${fmt(used - limit)}.`
        : undefined,
      short: `${fmt(used)}/${fmt(limit)}`,
      meter: { used, limit },
    });
  } else {
    checks.push({ key: "chars", state: "ok", title: `${fmt(used)} characters`, short: `${fmt(used)} chars` });
  }

  // Media: requirement and count. Not dimensions, which the card never sees.
  const n = input.mediaUrls.length;
  const max = rule?.maxTotalItems ?? null;
  // Each rule checked on its own rather than read off publishBlocker, which
  // stops at the first refusal and would hide a second one behind it.
  const mediaBlocker =
    rule?.requires === "video" && input.mediaUrls.every(isKnownNonVideo)
      ? `${name} needs a video.`
      : rule?.requires === "media" && n === 0
        ? `${name} needs an image or a video.`
        : null;
  if (mediaBlocker) {
    checks.push({
      key: "media",
      state: "bad",
      title: rule?.requires === "video" ? "Needs a video" : "Needs an image or video",
      sub: mediaBlocker,
      short: rule?.requires === "video" ? "Needs video" : "Needs media",
    });
  } else if (n === 0) {
    checks.push({ key: "media", state: "ok", title: "Text only", sub: `Media is optional on ${name}.`, short: "Text only" });
  } else if (max !== null && n > max) {
    checks.push({
      key: "media",
      state: "warn",
      title: `${n} attached, ${name} takes ${max}`,
      sub: "Remove some before sending.",
      short: `${n}/${max} media`,
    });
  } else {
    checks.push({
      key: "media",
      state: "ok",
      title: `${mediaNoun(input.mediaUrls)} attached`,
      sub: max !== null ? `${name} takes up to ${max}.` : undefined,
      short: mediaNoun(input.mediaUrls),
    });
  }

  // Platform settings that block (TikTok's audience).
  if (p === "tiktok" && !input.settings.privacyLevel) {
    checks.push({
      key: "settings",
      state: "bad",
      title: "Audience not chosen",
      sub: "Choose who can see this video in TikTok settings.",
      short: "Audience",
    });
  }

  // The connection, only when the payload says.
  const health = input.tokenHealthStatus;
  if (health) {
    // The server's `_CANNOT_PUBLISH` is exactly these two; anything else sends.
    if (health !== "expired" && health !== "needs_reconnection" && health !== "expiring_soon") {
      checks.push({ key: "account", state: "ok", title: "Account connected", short: "Connected" });
    } else if (health === "expiring_soon") {
      checks.push({
        key: "account",
        state: "warn",
        title: "Connection expiring soon",
        sub: "Reconnect it at antwork.io to keep posting.",
        short: "Expiring",
      });
    } else {
      checks.push({
        key: "account",
        state: "bad",
        title: "Account needs reconnecting",
        sub: "Reconnect it at antwork.io before this can go out.",
        short: "Reconnect",
      });
    }
  }
  return checks;
}
