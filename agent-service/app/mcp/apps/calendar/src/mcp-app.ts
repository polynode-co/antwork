// Antwork calendar MCP App. Bridge transport is shared across all Antwork
// MCP Apps via _shared/ui-bridge — only calendar-specific rendering lives
// here.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool, reportUiError } from "../../_shared/ui-bridge";
import { awaitSeededAccounts } from "../../_shared/seeded-accounts";
import { mountPostCard, extractPost, PLATFORM_SVG, type PostCardController, type PostPayload, type SocialAccount } from "../../_shared/post-card";

// Pre-load social accounts so the post-card detail modal can show the
// real author block on first paint (no "Your account" placeholder flash).
let cachedAccounts: SocialAccount[] = [];
async function preloadAccounts(workspaceId?: string) {
  try {
    // Prefer accounts seeded from the tool result that opened this iframe;
    // only call list_social_accounts when the server didn't ship them.
    const seeded = await awaitSeededAccounts();
    if (seeded && seeded.length > 0) {
      cachedAccounts = seeded as SocialAccount[];
      return;
    }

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
/** Month view: the day the user clicked in the grid, so the cell stays
 *  marked after a re-render. Null until they click one — landing on a
 *  highlighted day nobody chose would read as a selection they did not make. */
let selectedDate: string | null = null;
/** Narrow week view: the day whose agenda shows under the strip. Unlike the
 *  month grid this always has a value, because the strip IS how a day is
 *  read there — see defaultStripDate. */
let stripDate: string | null = null;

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

function parseDate(iso: string): Date {
  return new Date(iso + "T00:00:00");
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
  if (p === "x") return "𝕏";
  if (p === "instagram") return "IG";
  if (p === "facebook") return "fb";
  if (p === "threads") return "@";
  if (p === "tiktok") return "tt";
  if (p === "youtube") return "yt";
  if (p === "pinterest") return "pn";
  return p.slice(0, 2).toUpperCase();
}

function platformGlyph(platform: string): string {
  const glyph = PLATFORM_SVG[(platform || "").toLowerCase()];
  return glyph || escapeHtml(shortPlatform(platform || ""));
}

/** Lower-cased status, safe to drop into a class name. */
function statusOf(p: CalendarPost): string {
  return (p.status || "draft").toLowerCase().replace(/[^a-z_]/g, "");
}

function statusLabel(status: string): string {
  const s = status.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function postsOn(date: string): CalendarPost[] {
  return calendarData?.calendar[date] || [];
}

function timeOf(p: CalendarPost): string {
  return (p.time || "--:--").slice(0, 5);
}

/** "Oct 5 – 11", or "Sep 28 – Oct 4" when the week spans two months. */
function weekRangeLabel(start: Date): string {
  const end = addDays(start, 6);
  const m1 = MONTHS[start.getMonth()].slice(0, 3);
  const m2 = MONTHS[end.getMonth()].slice(0, 3);
  return m1 === m2
    ? `${m1} ${start.getDate()} – ${end.getDate()}`
    : `${m1} ${start.getDate()} – ${m2} ${end.getDate()}`;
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

const KEYED = new Set(["published", "scheduled", "failed"]);

function renderHeader(dates: string[]) {
  const long = viewMode === "week"
    ? weekRangeLabel(currentWeekStart)
    : `${MONTHS[currentMonth]} ${currentYear}`;
  const short = viewMode === "week"
    ? long
    : `${MONTHS[currentMonth].slice(0, 3)} ${currentYear}`;
  document.getElementById("cal-title")!.textContent = long;
  document.getElementById("cal-title-short")!.textContent = short;

  let total = 0;
  let failed = 0;
  let other = false;
  for (const d of dates) {
    for (const p of postsOn(d)) {
      total++;
      const s = statusOf(p);
      if (s === "failed") failed++;
      if (!KEYED.has(s)) other = true;
    }
  }
  const sub = document.getElementById("cal-sub")!;
  if (total === 0) {
    // "0 posts", not a sentence: this line has ~90px on a phone, and the
    // grid below already shows the empty days.
    sub.textContent = "0 posts";
  } else {
    sub.innerHTML =
      `${total} post${total === 1 ? "" : "s"}` +
      (failed > 0 ? ` · <span class="sub-failed">${failed} failed</span>` : "");
  }

  // The key only names what the dots can show. A draft with a proposed time
  // or a post mid-publish is grey, and only then does grey need a label.
  const otherKey = document.getElementById("key-other")!;
  otherKey.hidden = !other;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The days still ahead in this period that have nothing on them. Past days
 *  are left out: an empty Monday that is already over is not open. */
function openDays(dates: string[]): { open: string[]; upcoming: number } {
  const today = isoDate(new Date());
  const upcoming = dates.filter((d) => d >= today);
  return { open: upcoming.filter((d) => postsOn(d).length === 0), upcoming: upcoming.length };
}

/** A count, from the payload, of days with no post. Nothing here is a
 *  recommendation — the server sends no best-time data to recommend from. */
function renderSummary(dates: string[]) {
  const { open, upcoming } = openDays(dates);
  const el = document.getElementById("cal-summary")!;
  const period = viewMode === "week" ? "this week" : `in ${MONTHS[currentMonth]}`;
  if (upcoming === 0) {
    el.textContent = "";
    return;
  }
  const left = upcoming < dates.length ? " left" : "";
  if (open.length === 0) {
    el.textContent = `Every day${left} ${period} has a post`;
    return;
  }
  if (viewMode === "week" && open.length <= 3) {
    const names = open.map((d) => DAYS[(parseDate(d).getDay() + 6) % 7]);
    el.textContent = `No posts on ${joinNames(names)}`;
    return;
  }
  el.textContent = `${open.length} open day${open.length === 1 ? "" : "s"}${left} ${period}`;
}

// ── Week: columns ──

function renderWeekColumns(dates: string[]) {
  const todayStr = isoDate(new Date());
  let html = "";
  dates.forEach((date, i) => {
    const posts = postsOn(date);
    const cls = ["wk-col"];
    if (date === todayStr) cls.push("today");
    html += `<div class="${cls.join(" ")}" data-date="${date}">`;
    html += `<div class="wk-head"><span class="wk-dow">${DAYS[i]}</span>`;
    html += `<span class="wk-num">${Number(date.slice(8, 10))}</span></div>`;
    html += `<div class="wk-body">`;
    if (posts.length === 0) {
      html += `<span class="wk-empty">No posts</span>`;
    }
    for (const p of posts) {
      const s = statusOf(p);
      const text = p.text || "(no text)";
      const label = `${timeOf(p)} ${p.platform || ""} · ${statusLabel(s)} · ${text}`;
      html += `<button type="button" class="chip st s-${s}" data-id="${escapeHtml(p.id)}" data-date="${date}" title="${escapeHtml(label)}">`;
      html += `<span class="chip-top"><span class="chip-plat" aria-hidden="true">${platformGlyph(p.platform)}</span>`;
      html += `<span class="chip-time">${escapeHtml(timeOf(p))}</span></span>`;
      html += `<span class="chip-text">${escapeHtml(text)}</span>`;
      html += `</button>`;
    }
    html += `</div></div>`;
  });
  const grid = document.getElementById("wk-grid")!;
  grid.innerHTML = html;
  bindOpen(grid, ".chip[data-id]");
}

// ── Week: strip + day agenda ──

/** Today when it is in this week; else the first day with posts; else
 *  Monday. The strip needs a day to show, and the first of those is the one
 *  a person paging through weeks most likely came for. */
function defaultStripDate(dates: string[]): string {
  const todayStr = isoDate(new Date());
  if (dates.includes(todayStr)) return todayStr;
  return dates.find((d) => postsOn(d).length > 0) ?? dates[0];
}

function renderStrip(dates: string[]) {
  if (!stripDate || !dates.includes(stripDate)) stripDate = defaultStripDate(dates);
  const todayStr = isoDate(new Date());
  let html = "";
  dates.forEach((date, i) => {
    const posts = postsOn(date);
    const cls = ["strip-day"];
    if (date === todayStr) cls.push("today");
    if (date === stripDate) cls.push("sel");
    const n = posts.length;
    const aria = `${DAYS[i]} ${Number(date.slice(8, 10))}, ${n} post${n === 1 ? "" : "s"}`;
    html += `<button type="button" role="tab" class="${cls.join(" ")}" data-date="${date}" aria-selected="${date === stripDate}" aria-label="${aria}">`;
    html += `<span class="strip-dow">${DAYS[i].charAt(0)}</span>`;
    html += `<span class="strip-num">${Number(date.slice(8, 10))}</span>`;
    html += `<span class="strip-dots">`;
    // Three dots is the width of the cell; past three the count is in the
    // agenda one tap away.
    for (const p of posts.slice(0, 3)) html += `<span class="dot st s-${statusOf(p)}"></span>`;
    html += `</span></button>`;
  });
  const strip = document.getElementById("wk-strip")!;
  strip.innerHTML = html;
  strip.querySelectorAll<HTMLElement>(".strip-day").forEach((el) => {
    el.addEventListener("click", () => {
      stripDate = el.dataset.date!;
      renderStrip(dates);
    });
  });
  renderDayAgenda(stripDate);
}

function renderDayAgenda(date: string) {
  const el = document.getElementById("wk-day")!;
  const posts = postsOn(date);
  let html = agendaHead(date);
  if (posts.length === 0) {
    const d = parseDate(date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    html += `<div class="day-empty">No posts on ${escapeHtml(d)}.</div>`;
  } else {
    for (const p of posts) html += agendaRow(p, date);
  }
  el.innerHTML = html;
  bindOpen(el, ".agenda-row[data-id]");
}

// ── Month ──

function gridCells(): Array<{ date: string; outside: boolean }> {
  const cells: Array<{ date: string; outside: boolean }> = [];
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

// Four dots is where a ~50px month cell runs out, and past four the answer
// is the same either way — read the list.
const MAX_DOTS = 4;

function renderMonthGrid() {
  const todayStr = isoDate(new Date());
  const cells = gridCells();
  const lastRowStart = cells.length - 7;

  let html = "";
  for (const d of DAYS) html += `<div class="cal-weekday">${d}</div>`;

  cells.forEach((cell, i) => {
    const posts = cell.outside ? [] : postsOn(cell.date);
    const cls = ["cal-cell"];
    if (cell.outside) cls.push("outside");
    if (cell.date === todayStr) cls.push("today");
    if (posts.length > 0) cls.push("has-posts");
    if (i >= lastRowStart) cls.push("row-last");
    if (cell.date === selectedDate) cls.push("selected");

    html += `<div class="${cls.join(" ")}" data-date="${cell.date}">`;
    // Squaring-off cells stay blank. A greyed "29 30 31" from the previous
    // month reads as this month's dates at a glance.
    if (!cell.outside) html += `<span class="cal-date">${Number(cell.date.slice(8, 10))}</span>`;
    if (posts.length > 0) {
      html += `<span class="cal-dots">`;
      for (const p of posts.slice(0, MAX_DOTS)) html += `<span class="cal-dot st s-${statusOf(p)}"></span>`;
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

/** Focus a month-grid day: mark its cell and bring its agenda section into
 *  view. It is how you get from "the 12th looks busy" to what is on it. */
function selectDate(date: string) {
  selectedDate = date;
  document.querySelectorAll(".cal-cell.selected").forEach((el) => el.classList.remove("selected"));
  document.querySelector(`.cal-cell[data-date="${date}"]`)?.classList.add("selected");
  const section = document.querySelector(`#cal-agenda .agenda-head[data-date="${date}"]`);
  if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
}

const CHEVRON_RIGHT =
  '<svg class="agenda-open" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>';

function agendaHead(dateStr: string): string {
  const isToday = dateStr === isoDate(new Date());
  const head = parseDate(dateStr)
    .toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
    .toUpperCase();
  let html = `<div class="agenda-head${isToday ? " is-today" : ""}" data-date="${dateStr}">`;
  html += `<span>${escapeHtml(head)}</span>`;
  if (isToday) html += `<span class="agenda-today-tag">Today</span>`;
  html += `</div>`;
  return html;
}

function agendaRow(p: CalendarPost, dateStr: string): string {
  const status = statusOf(p);
  const text = p.text || "(no text)";
  const label = escapeHtml(p.platform || "unknown");
  let html = `<div class="agenda-row st s-${status}" data-id="${escapeHtml(p.id)}" data-date="${dateStr}" role="button" tabindex="0">`;
  html += `<span class="agenda-time">${escapeHtml(timeOf(p))}</span>`;
  html += `<span class="agenda-platform" title="${label}" aria-label="${label}">${platformGlyph(p.platform)}</span>`;
  // Full text in the DOM, one line by CSS ellipsis — a JS substring would
  // truncate at a fixed character count regardless of the width it got.
  html += `<span class="agenda-title" title="${escapeHtml(text)}">${escapeHtml(text)}</span>`;
  html += `<span class="agenda-state" title="${escapeHtml(statusLabel(status))}">`;
  html += `<span class="agenda-state-dot"></span>`;
  html += `<span class="agenda-state-label">${escapeHtml(statusLabel(status))}</span>`;
  html += `</span>`;
  html += CHEVRON_RIGHT;
  html += `</div>`;
  return html;
}

function renderMonthAgenda(dates: string[]) {
  const container = document.getElementById("cal-agenda")!;
  const empty = document.getElementById("cal-empty")!;
  const withPosts = dates.filter((d) => postsOn(d).length > 0);

  if (withPosts.length === 0) {
    container.innerHTML = "";
    empty.classList.add("visible");
    document.getElementById("cal-empty-title")!.textContent = `Nothing lands in ${MONTHS[currentMonth]}`;
    return;
  }
  empty.classList.remove("visible");

  let html = "";
  for (const dateStr of withPosts) {
    html += agendaHead(dateStr);
    for (const p of postsOn(dateStr)) html += agendaRow(p, dateStr);
  }
  container.innerHTML = html;
  bindOpen(container, ".agenda-row[data-id]");
}

/** Clicking (or Enter on) a chip or row opens that post's detail page. */
function bindOpen(root: HTMLElement, selector: string) {
  root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const open = () => {
      const date = el.dataset.date!;
      const post = postsOn(date).find((p) => p.id === el.dataset.id);
      if (post) void showDetail(post, date);
    };
    el.addEventListener("click", open);
    if (el.tagName !== "BUTTON") {
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    }
  });
}

function applyViewVisibility() {
  const week = viewMode === "week";
  document.getElementById("btn-view-week")!.classList.toggle("active", week);
  document.getElementById("btn-view-month")!.classList.toggle("active", !week);
  document.getElementById("btn-view-week")!.setAttribute("aria-selected", String(week));
  document.getElementById("btn-view-month")!.setAttribute("aria-selected", String(!week));
  document.getElementById("week")!.classList.toggle("visible", week);
  document.getElementById("month")!.classList.toggle("visible", !week);
}

function rerender() {
  if (!calendarData) return;
  applyViewVisibility();
  const dates = periodDates();
  renderHeader(dates);
  renderSummary(dates);
  if (viewMode === "week") {
    renderWeekColumns(dates);
    renderStrip(dates);
  } else {
    renderMonthGrid();
    renderMonthAgenda(dates);
  }
}

function setViewMode(next: ViewMode) {
  if (viewMode === next) return;
  viewMode = next;
  writeStoredView(next);
  // Each mode keeps its own anchor (initialized to today on load and moved
  // independently by stepBack / stepForward / goToday). Don't cross-derive —
  // rounding to the start of the month could land before the seeded data
  // range and make events disappear on view-toggle.
  rerender();
}

function stepBack() {
  if (viewMode === "week") {
    currentWeekStart = addDays(currentWeekStart, -7);
    stripDate = null;
  } else {
    currentMonth--;
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  }
  rerender();
}

function stepForward() {
  if (viewMode === "week") {
    currentWeekStart = addDays(currentWeekStart, 7);
    stripDate = null;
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
  stripDate = null;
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

  cardHost.innerHTML = "";

  detailController = mountPostCard(cardHost, calendarPostToPayload(post, date), {
    // In the card's own strip, not a bar above it — see MountPostCardOptions.
    backTo: { to: "Calendar", onBack: closeDetail },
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
  stripDate = null;
  document.getElementById("loading")!.style.display = "none";
  document.getElementById("calendar-wrapper")!.style.display = "flex";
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
