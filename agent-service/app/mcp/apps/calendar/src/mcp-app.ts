// Antwork calendar MCP App. Bridge transport is shared across all Antwork
// MCP Apps via _shared/ui-bridge — only calendar-specific rendering lives
// here.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool, reportUiError } from "../../_shared/ui-bridge";
import { awaitSeededAccounts } from "../../_shared/seeded-accounts";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";
import { mountPostCard, extractPost, type PostCardController, type PostPayload, type SocialAccount } from "../../_shared/post-card";

// Pre-load social accounts so the post-card detail modal can show the
// real author block on first paint (no "Your account" placeholder flash).
let cachedAccounts: SocialAccount[] = [];
async function preloadAccounts(workspaceId?: string) {
  try {
    // Prefer accounts seeded from the tool result that opened this iframe;
    // only call list_social_accounts when the server didn't ship them.
    const seeded = await awaitSeededAccounts();
    if (seeded && seeded.length > 0) return seeded as SocialAccount[];

    const args: Record<string, unknown> = {};
    if (workspaceId) args.workspace_id = workspaceId;
    const result = await callServerTool<{
      structuredContent?: { accounts?: SocialAccount[] };
      content?: Array<{ type: string; text?: string }>;
    }>("list_social_accounts", args);
    let list: SocialAccount[] = [];
    const sc = result?.structuredContent;
    if (sc && Array.isArray(sc.accounts)) {
      list = sc.accounts;
    } else {
      const tc = result?.content?.find((c) => c.type === "text");
      if (tc && typeof tc.text === "string") {
        try {
          const parsed = JSON.parse(tc.text) as { accounts?: SocialAccount[] };
          if (Array.isArray(parsed.accounts)) list = parsed.accounts;
        } catch {
          // error-reporting: log-only — probes a text block that may not be
          // JSON. A non-match is the normal case here, not a failure.
        }
      }
    }
    if (list.length > 0) cachedAccounts = list;
  } catch {
    // error-reporting: log-only — best-effort seeding; the post-card falls
    // back to fetching accounts itself.
  }
}

// Track the date range from the latest tool result so we can re-issue
// `get_calendar` against the same window when the user switches workspace
// or hits the manual refresh button.
let lastDateRange: { from?: string; to?: string } = {};
// Last workspace ID we rendered for — used by the refresh button so we can
// hit the same workspace without depending on the workspace-header's
// internal state.
let lastWorkspaceId: string | undefined;

/** Re-fetch `get_calendar` for the current workspace + date window and
 *  re-render. Shared between the workspace switcher and the refresh button. */
async function refetchCalendar(workspaceId: string | undefined): Promise<void> {
  document.getElementById("calendar-wrapper")!.style.display = "none";
  document.getElementById("loading")!.style.display = "block";
  document.getElementById("loading")!.innerHTML =
    '<div class="spinner"></div><div>Loading calendar…</div>';
  try {
    const args: Record<string, unknown> = {};
    if (workspaceId) args.workspace_id = workspaceId;
    if (lastDateRange.from) args.date_from = lastDateRange.from;
    if (lastDateRange.to) args.date_to = lastDateRange.to;
    const result = await callServerTool<unknown>("get_calendar", args);
    applyResult(result);
  } catch (err) {
    reportUiError(err, "calendar.get_calendar_refetch");
    document.getElementById("loading")!.textContent =
      "Couldn't load calendar for this workspace.";
  }
}

const wsHeader = mountWorkspaceHeader({
  onWorkspaceChange: async (id) => {
    lastWorkspaceId = id;
    await refetchCalendar(id);
  },
});

// ── Types ────────────────────────────────────────────────────────────

interface CalendarPost {
  id: string;
  text: string;
  platform: string;
  status: string;
  time: string;
}

interface CalendarData {
  calendar: Record<string, CalendarPost[]>;
  dateRange: { from: string; to: string };
  totalPosts: number;
  workspaceId?: string;
}

// Event chips are uniform across platforms (matches the rest of the
// workspace UI). Status differentiation comes from the colored dot
// (.dot-draft / .dot-scheduled / .dot-published); platform identity
// shows in the detail popup. Using CSS vars so the chip flips with
// prefers-color-scheme via design-tokens.css.
const EVENT_CHIP_BG = "var(--bg-3)";
const EVENT_CHIP_TEXT = "var(--text)";

function getColor(_platform: string) {
  return { bg: EVENT_CHIP_BG, text: EVENT_CHIP_TEXT };
}

// ── Calendar rendering ───────────────────────────────────────────────

type ViewMode = "week" | "month";

const VIEW_STORAGE_KEY = "antwork.calendar.view";

function readStoredView(): ViewMode {
  try {
    const v = localStorage.getItem(VIEW_STORAGE_KEY);
    if (v === "week" || v === "month") return v;
  } catch {
    // error-reporting: log-only — a sandboxed iframe may block storage, and
    // the default view below is a complete answer.
  }
  return "week";
}

function writeStoredView(v: ViewMode) {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, v);
  } catch {
    // error-reporting: log-only — storage may be blocked; the view simply
    // does not persist across mounts.
  }
}

let viewMode: ViewMode = readStoredView();
let currentYear = 0;
let currentMonth = 0;
let currentWeekStart: Date = new Date();
let calendarData: CalendarData | null = null;

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function startOfWeek(d: Date): Date {
  // Monday-first week, matching the DAYS array.
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (out.getDay() + 6) % 7;
  out.setDate(out.getDate() - dow);
  return out;
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

function shortDate(d: Date): string {
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function shortPlatform(p: string): string {
  if (p === "linkedin") return "in";
  if (p === "x") return "\ud835\udd4f";
  if (p === "instagram") return "IG";
  if (p === "facebook") return "fb";
  if (p === "threads") return "@";
  if (p === "tiktok") return "tt";
  if (p === "youtube") return "yt";
  if (p === "pinterest") return "pn";
  return p.slice(0, 2).toUpperCase();
}

function renderGrid() {
  if (!calendarData) return;

  const container = document.getElementById("calendar-container")!;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  const firstDay = new Date(currentYear, currentMonth, 1).getDay();
  const startOffset = firstDay === 0 ? 6 : firstDay - 1;
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

  document.getElementById("cal-title")!.textContent = `${MONTHS[currentMonth]} ${currentYear}`;
  // Range hint: "May 1 \u2014 May 31" in mono
  const rangeStart = new Date(currentYear, currentMonth, 1).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const rangeEnd = new Date(currentYear, currentMonth, daysInMonth).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const rangeEl = document.getElementById("cal-range");
  if (rangeEl) rangeEl.textContent = `${rangeStart} \u2014 ${rangeEnd}`;

  let html = "";
  for (const d of DAYS) {
    html += `<div class="day-header">${d}</div>`;
  }
  for (let i = 0; i < startOffset; i++) {
    html += `<div class="day-cell empty"></div>`;
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${currentYear}-${pad(currentMonth + 1)}-${pad(day)}`;
    const posts = calendarData.calendar[dateStr] || [];
    const isToday = dateStr === todayStr;
    const dow = (new Date(currentYear, currentMonth, day).getDay() + 6) % 7;
    const isWeekend = dow >= 5;

    const cellCls = ["day-cell"];
    if (isToday) cellCls.push("today");
    else if (isWeekend) cellCls.push("weekend");

    html += `<div class="${cellCls.join(" ")}">`;
    html += `<div class="day-row">`;
    html += `<span class="day-num">${day}</span>`;
    if (isToday) html += `<span class="today-pill">TODAY</span>`;
    html += `</div>`;

    // Compact single-line pills \u2014 colored status dot + time + truncated caption.
    // Denser than the two-line stack so 4 events fit per cell at desktop widths
    // before the overflow link kicks in.
    const maxShow = 4;
    for (let i = 0; i < Math.min(posts.length, maxShow); i++) {
      const p = posts[i];
      const status = (p.status || "draft").toLowerCase();
      const time = p.time ? p.time.slice(0, 5) : "\u2014";
      const label = p.text
        ? p.text.substring(0, 40) + (p.text.length > 40 ? "\u2026" : "")
        : "(no text)";

      html += `<div class="event event-pill s-${status}" data-id="${p.id}" data-date="${dateStr}">`;
      html += `<span class="event-pill-dot"></span>`;
      html += `<span class="event-pill-time">${escapeHtml(time)}</span>`;
      html += `<span class="event-pill-text">${escapeHtml(label)}</span>`;
      html += `</div>`;
    }

    if (posts.length > maxShow) {
      html += `<div class="more-link">+${posts.length - maxShow} more</div>`;
    }
    html += `</div>`;
  }

  const totalCells = startOffset + daysInMonth;
  const remainder = totalCells % 7;
  if (remainder > 0) {
    for (let i = 0; i < 7 - remainder; i++) {
      html += `<div class="day-cell empty"></div>`;
    }
  }

  container.innerHTML = html;

  container.querySelectorAll(".event[data-id]").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.getAttribute("data-id")!;
      const date = el.getAttribute("data-date")!;
      const posts = calendarData?.calendar[date] || [];
      const post = posts.find((p) => p.id === id);
      if (post) showDetail(post, date);
    });
  });
}

function renderAgenda() {
  if (!calendarData) return;

  const container = document.getElementById("agenda-container")!;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  // Filter to days in the current month that have posts, sorted chronologically.
  const monthPrefix = `${currentYear}-${pad(currentMonth + 1)}-`;
  const dates = Object.keys(calendarData.calendar)
    .filter((d) => d.startsWith(monthPrefix) && calendarData!.calendar[d].length > 0)
    .sort();

  if (dates.length === 0) {
    container.innerHTML = `<div class="agenda-empty">No posts scheduled in ${MONTHS[currentMonth]} ${currentYear}.</div>`;
    return;
  }

  let html = "";
  for (const dateStr of dates) {
    const d = new Date(dateStr + "T00:00:00");
    const dayName = DAYS[(d.getDay() + 6) % 7];
    const dayNum = d.getDate();
    const isToday = dateStr === todayStr;
    const dateLabel = isToday
      ? `Today &middot; ${dayName} ${dayNum}`
      : `${dayName} ${dayNum}`;

    html += `<div class="agenda-day">`;
    html += `<div class="agenda-date${isToday ? " today" : ""}">${dateLabel}</div>`;

    const posts = calendarData.calendar[dateStr];
    for (const p of posts) {
      const status = (p.status || "draft").toLowerCase();
      const text = p.text
        ? p.text.substring(0, 120) + (p.text.length > 120 ? "…" : "")
        : "(no text)";
      const platforms = p.platform
        ? `<span class="agenda-platform">${escapeHtml(p.platform)}</span>`
        : "";

      html += `<div class="agenda-event s-${status}" data-id="${p.id}" data-date="${dateStr}">`;
      html += `<div class="agenda-event-bar"></div>`;
      html += `<div class="agenda-event-time">${(p.time || "--:--").slice(0, 5)}</div>`;
      html += `<div class="agenda-event-body">`;
      html += `<div class="agenda-event-text">${escapeHtml(text)}</div>`;
      if (platforms) {
        html += `<div class="agenda-event-meta">${platforms}</div>`;
      }
      html += `</div></div>`;
    }
    html += `</div>`;
  }

  container.innerHTML = html;

  container.querySelectorAll(".agenda-event[data-id]").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.getAttribute("data-id")!;
      const date = el.getAttribute("data-date")!;
      const posts = calendarData?.calendar[date] || [];
      const post = posts.find((p) => p.id === id);
      if (post) showDetail(post, date);
    });
  });
}

function renderWeek() {
  if (!calendarData) return;
  const container = document.getElementById("week-container")!;
  const todayStr = isoDate(new Date());

  const days: Date[] = [];
  for (let i = 0; i < 7; i++) days.push(addDays(currentWeekStart, i));

  document.getElementById("cal-title")!.textContent = `Week of ${shortDate(days[0])}`;
  const rangeEl = document.getElementById("cal-range");
  if (rangeEl) rangeEl.textContent = `${shortDate(days[0])} — ${shortDate(days[6])}`;

  let html = "";
  for (const d of days) {
    const dateStr = isoDate(d);
    const posts = calendarData.calendar[dateStr] || [];
    const isToday = dateStr === todayStr;
    const dayName = DAYS[(d.getDay() + 6) % 7];
    const dayNum = d.getDate();

    const cls = ["week-day"];
    if (isToday) cls.push("today");
    if (posts.length === 0) cls.push("empty");

    html += `<div class="${cls.join(" ")}">`;
    html += `<div class="week-day-header">`;
    html += `<span class="week-day-name">${isToday ? "Today" : dayName}</span>`;
    html += `<span class="week-day-num">${dayNum}</span>`;
    html += `</div>`;
    html += `<div class="week-day-events">`;
    if (posts.length === 0) {
      html += `<div class="week-day-empty">No posts</div>`;
    } else {
      for (const p of posts) {
        const status = (p.status || "draft").toLowerCase();
        const platform = p.platform || "";
        const time = p.time ? p.time.slice(0, 5) : "—";
        const label = p.text
          ? p.text.substring(0, 100) + (p.text.length > 100 ? "…" : "")
          : "(no text)";

        html += `<div class="event s-${status}" data-id="${p.id}" data-date="${dateStr}">`;
        html += `<div class="event-bar"></div>`;
        html += `<div class="event-body">`;
        html += `<div class="event-time">${escapeHtml(time)} · ${escapeHtml(shortPlatform(platform))}</div>`;
        html += `<div class="event-text">${escapeHtml(label)}</div>`;
        html += `</div></div>`;
      }
    }
    html += `</div></div>`;
  }
  container.innerHTML = html;

  container.querySelectorAll(".event[data-id]").forEach((el) => {
    el.addEventListener("click", () => {
      const id = el.getAttribute("data-id")!;
      const date = el.getAttribute("data-date")!;
      const dayPosts = calendarData?.calendar[date] || [];
      const post = dayPosts.find((p) => p.id === id);
      if (post) showDetail(post, date);
    });
  });
}

function applyViewVisibility() {
  const week = document.getElementById("week-container")!;
  const month = document.getElementById("calendar-container")!;
  if (viewMode === "week") {
    week.style.display = "flex";
    month.style.display = "none";
  } else {
    week.style.display = "none";
    month.style.display = "grid";
  }
  document.getElementById("btn-view-week")!.classList.toggle("active", viewMode === "week");
  document.getElementById("btn-view-month")!.classList.toggle("active", viewMode === "month");
  document.getElementById("btn-view-week")!.setAttribute("aria-selected", String(viewMode === "week"));
  document.getElementById("btn-view-month")!.setAttribute("aria-selected", String(viewMode === "month"));
}

function rerender() {
  applyViewVisibility();
  if (viewMode === "week") renderWeek();
  else renderGrid();
  renderAgenda();
}

function setViewMode(next: ViewMode) {
  if (viewMode === next) return;
  viewMode = next;
  writeStoredView(next);
  // Each mode keeps its own anchor (initialized to today on load and
  // moved independently by stepBack / stepForward / goToday). Don't
  // cross-derive — that was rounding to the start of the month, which
  // could land before the seeded data range and make events disappear
  // on view-toggle. If the user navigated far away in one mode, the
  // other mode still shows whatever they anchored on there.
  rerender();
}

function stepBack() {
  if (viewMode === "week") {
    currentWeekStart = addDays(currentWeekStart, -7);
  } else {
    currentMonth--;
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  }
  rerender();
}

function stepForward() {
  if (viewMode === "week") {
    currentWeekStart = addDays(currentWeekStart, 7);
  } else {
    currentMonth++;
    if (currentMonth > 11) { currentMonth = 0; currentYear++; }
  }
  rerender();
}

function goToday() {
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  currentWeekStart = startOfWeek(now);
  rerender();
}

// ── Detail panel ─────────────────────────────────────────────────────

// The calendar used to render its own bespoke "POST DETAIL" panel that
// drifted from the posts-table modal in styling and capabilities (no
// media, no per-platform tabs, no edit). To keep the post preview a
// single shared surface, mount the same `post-card` component the
// posts-table modal uses. Optimistic mount from the calendar row, then
// `get_post` for the canonical payload, then `controller.update()`
// re-renders without flicker.

let detailController: PostCardController | null = null;

function calendarPostToPayload(post: CalendarPost, date: string): PostPayload {
  // Calendar dates are YYYY-MM-DD; combine with `time` (HH:MM) into an
  // ISO-ish string the post-card can parse for its meta bar.
  let scheduledFor: string | undefined;
  if (date) {
    scheduledFor = post.time ? `${date}T${post.time}:00` : `${date}T00:00:00`;
  }
  return {
    id: post.id,
    text: post.text,
    platform: post.platform || undefined,
    status: post.status,
    scheduledFor,
  };
}

function closeDetail() {
  document.getElementById("detail-overlay")!.classList.remove("visible");
  if (detailController) {
    detailController.destroy();
    detailController = null;
  }
}

async function showDetail(post: CalendarPost, date: string) {
  const overlay = document.getElementById("detail-overlay")!;
  const cardHost = document.getElementById("detail-card-host")!;

  overlay.classList.add("visible");
  cardHost.innerHTML = "";

  detailController = mountPostCard(cardHost, calendarPostToPayload(post, date), {
    editable: true,
    onClose: closeDetail,
    seedAccounts: cachedAccounts,
  });

  try {
    const result = await callServerTool<unknown>("get_post", { post_id: post.id });
    const full = extractPost(result);
    if (full && (full.id || full.postId) && detailController) {
      detailController.update(full);
    }
  } catch (err) {
    reportUiError(err, "calendar.get_post");
  }
}

// Backdrop click + Escape close. The post-card supplies its own Close
// button via the `onClose` option above.
document.getElementById("detail-overlay")!.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeDetail();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDetail();
});

document.getElementById("btn-prev")!.addEventListener("click", stepBack);
document.getElementById("btn-next")!.addEventListener("click", stepForward);
document.getElementById("btn-today")!.addEventListener("click", goToday);
document.getElementById("btn-view-week")!.addEventListener("click", () => setViewMode("week"));
document.getElementById("btn-view-month")!.addEventListener("click", () => setViewMode("month"));

// ── Init ─────────────────────────────────────────────────────────────

function initFromData(data: CalendarData) {
  calendarData = data;
  lastDateRange = {
    from: data.dateRange?.from,
    to: data.dateRange?.to,
  };

  if (data.workspaceId) {
    lastWorkspaceId = data.workspaceId;
    wsHeader.setWorkspaceId(data.workspaceId);
  }

  // Anchor on today by default — most users want to see "what's coming
  // up", not "what's at the start of the data range we got back".
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  currentWeekStart = startOfWeek(now);

  document.getElementById("loading")!.style.display = "none";
  document.getElementById("calendar-wrapper")!.style.display = "block";
  rerender();
}

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

function applyResult(raw: unknown) {
  const params = (raw ?? {}) as ToolResultParams;
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const data = JSON.parse(tc.text) as CalendarData;
      if (data.calendar) { initFromData(data); return; }
    } catch {
      // error-reporting: log-only — probes a text block that may not be JSON.
      // A non-match is the normal case here, not a failure.
    }
  }

  if (params.structuredContent) {
    const data = params.structuredContent as CalendarData;
    if (data.calendar) { initFromData(data); return; }
  }

  document.getElementById("loading")!.innerHTML =
    "No calendar data received. Ask the assistant to show your calendar.";
}

onToolResult(applyResult);

// ── Manual refresh ────────────────────────────────────────────────────
// MCP hosts open a fresh iframe per tool call, so this iframe never
// auto-rehydrates when the user creates/updates/publishes a post elsewhere
// in the chat. The refresh button lets the user re-fetch on demand.
const refreshBtn = document.getElementById("refresh") as HTMLButtonElement | null;
if (refreshBtn) {
  refreshBtn.addEventListener("click", async () => {
    if (refreshBtn.disabled) return;
    refreshBtn.disabled = true;
    refreshBtn.classList.add("refreshing");
    try {
      await refetchCalendar(lastWorkspaceId);
    } finally {
      refreshBtn.classList.remove("refreshing");
      refreshBtn.disabled = false;
    }
  });
}

connect({ appInfo: { name: "Antwork Calendar", version: "1.0.0" }, appSlug: "calendar" });

// Race the social-accounts fetch with the get_calendar result so the post
// detail modal can render the real author block on first click instead of
// flashing "Your account" while we wait.
void preloadAccounts();
