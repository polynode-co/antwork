import { PLATFORM_MEDIA_RULES } from "./platform-media-rules";
import { postChecks, type PostCheck, type PostCheckInput } from "./post-checks";

/**
 * The post card's one status line, under its header.
 *
 * It replaced the checks rail: a column of five ticks to answer one question,
 * "can this go out?". A post that can is green and says why in one breath; a
 * post that cannot is red and names the single thing in the way, with the
 * button that fixes it. The checks themselves are `postChecks`, unchanged, so
 * the line and the disabled Schedule / Publish buttons cannot disagree.
 */
export type StatusTone = "ok" | "warn" | "bad" | "scheduled" | "published" | "failed";

/** The button the line carries, when there is one thing to do about it. */
export type StatusFix = "media" | "settings" | "text" | "reschedule" | "view";

export interface StatusLine {
  tone: StatusTone;
  /** Bold lead, e.g. "Ready to post". */
  main: string;
  /** The rest of the line on a wide card; "" for none. */
  detail: string;
  /** The rest of the line on a narrow card. */
  short: string;
  fix: StatusFix | null;
  fixLabel?: string;
}

export interface StatusLineInput extends PostCheckInput {
  status?: string;
  scheduledFor?: string;
  publishedAt?: string;
  /** The live post, once published. */
  publishedUrl?: string;
  /** Why it did not publish, from `platformStatus`. */
  errorMessage?: string;
  now?: Date;
  /** IANA zone the scheduled time is shown in; the viewer's by default. */
  timeZone?: string;
}

const PLATFORM_LABEL: Record<string, string> = {
  linkedin: "LinkedIn",
  x: "X",
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
  tiktok: "TikTok",
  youtube: "YouTube",
  pinterest: "Pinterest",
};

function platformName(platform: string): string {
  const p = (platform || "").toLowerCase();
  return PLATFORM_LABEL[p] || PLATFORM_MEDIA_RULES[p]?.displayName || platform;
}

function sentence(text: string): string {
  return text.replace(/\.\s*$/, "");
}

function lowerFirst(text: string): string {
  return text ? text[0].toLowerCase() + text.slice(1) : text;
}

/** "in 14 h", "in 35 min", "in 3 days". */
export function goesOutIn(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `in ${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `in ${h} h`;
  return `in ${Math.round(h / 24)} days`;
}

/** "just now", "12 min ago", "2 h ago", "3 days ago", else the date. */
export function timeAgo(then: Date, now: Date): string {
  const min = Math.round((now.getTime() - then.getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} day${d === 1 ? "" : "s"} ago`;
  return then.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** "Tue 16 Oct, 9:30" in the viewer's locale for the names. */
export function whenLabel(at: Date, timeZone?: string): string {
  const day = at.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone });
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone });
  return `${day.replace(/,/g, "")}, ${time}`;
}

/** One check as a clause of the green line: "861 / 3,000 characters", "text only". */
function clause(c: PostCheck): string {
  return c.key === "chars" ? c.title : lowerFirst(c.title);
}

export function postStatusLine(input: StatusLineInput): StatusLine {
  const status = (input.status || "draft").toLowerCase();
  const now = input.now ?? new Date();

  if (status === "published") {
    const at = input.publishedAt ? new Date(input.publishedAt) : null;
    const when = at && !isNaN(at.getTime()) ? ` · ${timeAgo(at, now)}` : "";
    return {
      tone: "published",
      main: `Published${when}`,
      detail: "",
      short: "",
      fix: input.publishedUrl ? "view" : null,
      fixLabel: input.publishedUrl ? `View on ${platformName(input.platform)}` : undefined,
    };
  }

  if (status === "failed") {
    const why = input.errorMessage ? sentence(input.errorMessage) : "";
    return { tone: "failed", main: "Didn't publish", detail: why, short: why, fix: null };
  }

  const checks = postChecks(input);
  const bad = checks.filter((c) => c.state === "bad");
  if (bad.length > 0) {
    const first = bad[0];
    const why = sentence(first.sub || first.title);
    const fix: Pick<StatusLine, "fix" | "fixLabel"> =
      first.key === "media"
        ? { fix: "media", fixLabel: "Add media" }
        : first.key === "settings"
          ? { fix: "settings", fixLabel: "Choose audience" }
          : first.key === "chars"
            ? { fix: "text", fixLabel: "Edit text" }
            : { fix: null };
    return {
      tone: "bad",
      main: `${bad.length} thing${bad.length === 1 ? "" : "s"} before it can publish`,
      detail: why,
      short: why,
      ...fix,
    };
  }

  if (status === "scheduled" && input.scheduledFor) {
    const at = new Date(input.scheduledFor);
    if (!isNaN(at.getTime())) {
      const zone = input.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      const left = at.getTime() - now.getTime();
      const tail = left > 0 ? `goes out ${goesOutIn(left)}` : "time passed";
      return {
        tone: "scheduled",
        main: `Scheduled · ${whenLabel(at, input.timeZone)}`,
        detail: zone ? `${zone} · ${tail}` : tail,
        short: tail,
        fix: "reschedule",
        fixLabel: "Change time",
      };
    }
  }

  const warn = checks.some((c) => c.state === "warn");
  const chars = checks.find((c) => c.key === "chars");
  return {
    tone: warn ? "warn" : "ok",
    main: "Ready to post",
    detail: checks.map(clause).join(" · "),
    short: chars ? chars.title.replace(/ characters$/, "") : "",
    fix: null,
  };
}
