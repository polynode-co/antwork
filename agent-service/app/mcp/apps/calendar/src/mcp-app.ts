// Antwork calendar MCP App. Bridge transport is shared across all Antwork
// MCP Apps via _shared/ui-bridge — only calendar-specific rendering lives
// here.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool, reportUiError } from "../../_shared/ui-bridge";
import { awaitSeededAccounts } from "../../_shared/seeded-accounts";
import { mountPostCard, extractPost, PLATFORM_SVG, type PostCardController, type PostPayload, type SocialAccount } from "../../_shared/post-card";
import { buildBackBar } from "../../_shared/back-bar";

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
// `get_calendar` against the same window when the user hits the manual
// refresh button.
let lastDateRange: { from?: string; to?: string } = {};
// Last workspace ID we rendered for — the refresh button re-fetches this
// workspace rather than whatever the user's default resolves to now.
let lastWorkspaceId: string | undefined;

/** Re-fetch `get_calendar` for the current workspace + date window and
 *  re-render. Backs the refresh button. */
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
/** Day the user clicked in the grid, so the cell stays marked after a
 *  re-render. Null until they click one — landing on a highlighted day
 *  nobody chose would read as a selection the user did not make. */
let selectedDate: string | null = null;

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

function renderMeta(dates: string[]) {
  const counts = new Map<string, number>();
  for (const d of dates) {
    for (const p of calendarData!.calendar[d] || []) {
      const s = (p.status || "draft").toLowerCase();
      counts.set(s, (counts.get(s) || 0) + 1);
    }
  }
  const rangeEl = document.getElementById("cal-range")!;
  const first = new Date(dates[0] + "T00:00:00");
  const last = new Date(dates[dates.length - 1] + "T00:00:00");
  rangeEl.textContent = `${shortDate(first)} — ${shortDate(last)}`;

  // Order the tiers rather than iterating insertion order, so the strip reads
  // the same from one month to the next.
  const parts: string[] = [];
  for (const s of ["published", "scheduled", "draft", "failed"]) {
    const n = counts.get(s);
    if (n) parts.push(`${n} ${s}`);
  }
  document.getElementById("cal-count")!.textContent =
    parts.length > 0 ? parts.join(" · ") : "Nothing scheduled";
}

/** Every date in the current period, whether or not it holds posts. */
function periodDates(): string[] {
  const out: string[] = [];
  if (viewMode === "week") {
    for (let i = 0; i < 7; i++) out.push(isoDate(addDays(currentWeekStart, i)));
    return out;
  }
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  for (let day = 1; day <= daysInMonth; day++) {
    out.push(`${currentYear}-${pad(currentMonth + 1)}-${pad(day)}`);
  }
  return out;
}

/** The cells the grid draws: the period's own days, plus — in month view —
 *  the leading and trailing days that square the weeks off. */
function gridCells(): Array<{ date: string; outside: boolean }> {
  const cells: Array<{ date: string; outside: boolean }> = [];
  if (viewMode === "week") {
    for (const date of periodDates()) cells.push({ date, outside: false });
    return cells;
  }
  const first = new Date(currentYear, currentMonth, 1);
  const startOffset = (first.getDay() + 6) % 7;
  for (let i = startOffset; i > 0; i--) {
    cells.push({ date: isoDate(addDays(first, -i)), outside: true });
  }
  for (const date of periodDates()) cells.push({ date, outside: false });
  const last = new Date(currentYear, currentMonth + 1, 0);
  const trailing = (7 - (cells.length % 7)) % 7;
  for (let i = 1; i <= trailing; i++) {
    cells.push({ date: isoDate(addDays(last, i)), outside: true });
  }
  return cells;
}

// A day's dots are density, not status: the grid answers "which days are
// busy", the agenda answers "with what". Four is where 84px of column runs
// out, and past four the answer is the same either way — read the list.
const MAX_DOTS = 4;

function renderGrid() {
  if (!calendarData) return;

  const todayStr = isoDate(new Date());
  const cells = gridCells();
  const lastRowStart = cells.length - 7;

  let html = "";
  for (const d of DAYS) {
    html += `<div class="cal-weekday">${d}</div>`;
  }

  cells.forEach((cell, i) => {
    const posts = calendarData!.calendar[cell.date] || [];
    const cls = ["cal-cell"];
    if (cell.outside) cls.push("outside");
    if (cell.date === todayStr) cls.push("today");
    if (posts.length > 0) cls.push("has-posts");
    if (i >= lastRowStart) cls.push("row-last");
    if (cell.date === selectedDate) cls.push("selected");

    html += `<div class="${cls.join(" ")}" data-date="${cell.date}">`;
    // Squaring-off cells stay blank. A greyed "29 30 31" from the previous
    // month reads as this month's dates at a glance, and there is nothing to
    // click there — the agenda below only covers the period.
    if (!cell.outside) {
      html += `<span class="cal-date">${Number(cell.date.slice(8, 10))}</span>`;
    }
    if (posts.length > 0) {
      html += `<span class="cal-dots">`;
      html += `<span class="cal-dot"></span>`.repeat(Math.min(posts.length, MAX_DOTS));
      html += `</span>`;
    }
    html += `</div>`;
  });

  const container = document.getElementById("cal-grid")!;
  container.innerHTML = html;

  container.querySelectorAll<HTMLElement>(".cal-cell.has-posts").forEach((el) => {
    el.addEventListener("click", () => selectDate(el.dataset.date!));
  });
}

/** Focus a day: mark its cell and bring its agenda section into view. This is
 *  the whole point of a grid with no captions — it is how you get from "the
 *  12th looks busy" to reading what is on the 12th. */
function selectDate(date: string) {
  selectedDate = date;
  document.querySelectorAll(".cal-cell.selected").forEach((el) => el.classList.remove("selected"));
  document.querySelector(`.cal-cell[data-date="${date}"]`)?.classList.add("selected");
  const section = document.querySelector(`.agenda-head[data-date="${date}"]`);
  if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
}

function platformBadge(platform: string): string {
  const glyph = PLATFORM_SVG[(platform || "").toLowerCase()];
  const label = escapeHtml(platform || "unknown");
  const inner = glyph || escapeHtml(shortPlatform(platform || ""));
  return `<span class="agenda-platform" title="${label}" aria-label="${label}">${inner}</span>`;
}

const CHEVRON_RIGHT =
  '<svg class="agenda-open" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>';

function statusLabel(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function renderAgenda(dates: string[]) {
  if (!calendarData) return;

  const container = document.getElementById("cal-agenda")!;
  const empty = document.getElementById("cal-empty")!;
  const todayStr = isoDate(new Date());
  const withPosts = dates.filter((d) => (calendarData!.calendar[d] || []).length > 0);

  if (withPosts.length === 0) {
    container.innerHTML = "";
    empty.classList.add("visible");
    document.getElementById("cal-empty-title")!.textContent =
      viewMode === "week"
        ? "Nothing lands this week"
        : `Nothing lands in ${MONTHS[currentMonth]}`;
    return;
  }
  empty.classList.remove("visible");

  let html = "";
  for (const dateStr of withPosts) {
    const d = new Date(dateStr + "T00:00:00");
    const head = d
      .toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
      .toUpperCase();

    html += `<div class="agenda-head" data-date="${dateStr}">`;
    html += `<span>${escapeHtml(head)}</span>`;
    if (dateStr === todayStr) html += `<span class="agenda-today-tag">Today</span>`;
    html += `</div>`;

    for (const p of calendarData.calendar[dateStr]) {
      const status = (p.status || "draft").toLowerCase();
      const text = p.text || "(no text)";
      html += `<div class="agenda-row s-${status}" data-id="${p.id}" data-date="${dateStr}">`;
      html += `<span class="agenda-time">${escapeHtml((p.time || "--:--").slice(0, 5))}</span>`;
      html += platformBadge(p.platform);
      // Full text in the DOM, one line by CSS ellipsis — a JS substring would
      // truncate at a fixed character count regardless of the width it got.
      html += `<span class="agenda-title" title="${escapeHtml(text)}">${escapeHtml(text)}</span>`;
      html += `<span class="agenda-state">`;
      html += `<span class="agenda-state-dot"></span>`;
      html += `<span class="agenda-state-label">${escapeHtml(statusLabel(status))}</span>`;
      html += `</span>`;
      html += CHEVRON_RIGHT;
      html += `</div>`;
    }
  }

  container.innerHTML = html;

  container.querySelectorAll<HTMLElement>(".agenda-row[data-id]").forEach((el) => {
    el.addEventListener("click", () => {
      const date = el.dataset.date!;
      const post = (calendarData?.calendar[date] || []).find((p) => p.id === el.dataset.id);
      if (post) showDetail(post, date);
    });
  });
}

function applyViewVisibility() {
  const week = viewMode === "week";
  document.getElementById("btn-view-week")!.classList.toggle("active", week);
  document.getElementById("btn-view-month")!.classList.toggle("active", !week);
  document.getElementById("btn-view-week")!.setAttribute("aria-selected", String(week));
  document.getElementById("btn-view-month")!.setAttribute("aria-selected", String(!week));
}

function rerender() {
  applyViewVisibility();
  document.getElementById("cal-title")!.textContent =
    viewMode === "week"
      ? `Week of ${shortDate(currentWeekStart)}`
      : `${MONTHS[currentMonth]} ${currentYear}`;
  const dates = periodDates();
  renderMeta(dates);
  renderGrid();
  renderAgenda(dates);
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
  document.getElementById("calendar-wrapper")!.classList.remove("detail-open");
  document.getElementById("detail-back")!.innerHTML = "";
  if (detailController) {
    detailController.destroy();
    detailController = null;
  }
}

async function showDetail(post: CalendarPost, date: string) {
  const overlay = document.getElementById("detail-overlay")!;
  const wrapper = document.getElementById("calendar-wrapper")!;
  const cardHost = document.getElementById("detail-card-host")!;

  overlay.classList.add("visible");
  wrapper.classList.add("detail-open");
  // The grid may have been scrolled to a week in the middle of the month when
  // the event was clicked; a page that opens mid-content reads broken.
  wrapper.scrollTop = 0;

  const back = document.getElementById("detail-back")!;
  back.innerHTML = "";
  back.appendChild(buildBackBar({ to: "Calendar", onBack: closeDetail }));

  cardHost.innerHTML = "";

  detailController = mountPostCard(cardHost, calendarPostToPayload(post, date), {
    editable: true,
    // No onClose: the back bar is the way out, and an X in the card's corner
    // beside it would be a second control for one action.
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

// The back bar is the pointer route out; Escape is the keyboard one. There is
// no backdrop to click any more — that was the overlay's only other exit.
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
  }

  // Anchor on today by default — most users want to see "what's coming
  // up", not "what's at the start of the data range we got back".
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  currentWeekStart = startOfWeek(now);

  selectedDate = null;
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
