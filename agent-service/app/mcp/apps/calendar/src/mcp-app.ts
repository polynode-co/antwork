// Antwork calendar MCP App. Bridge transport is shared across all Antwork
// MCP Apps via _shared/ui-bridge — only calendar-specific rendering lives
// here.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool } from "../../_shared/ui-bridge";

// ── Types ────────────────────────────────────────────────────────────

interface CalendarPost {
  id: string;
  text: string;
  platforms: string[];
  status: string;
  time: string;
}

interface CalendarData {
  calendar: Record<string, CalendarPost[]>;
  dateRange: { from: string; to: string };
  totalPosts: number;
}

// ── Platform colors ──────────────────────────────────────────────────

const PLATFORM_COLORS: Record<string, { bg: string; text: string }> = {
  x: { bg: "#0c4a6e", text: "#7dd3fc" },
  linkedin: { bg: "#1e3a5f", text: "#93c5fd" },
  facebook: { bg: "#312e81", text: "#a5b4fc" },
  instagram: { bg: "#4c1d95", text: "#c4b5fd" },
  youtube: { bg: "#7f1d1d", text: "#fca5a5" },
  threads: { bg: "#1a1a2e", text: "#d4d4d8" },
  tiktok: { bg: "#164e63", text: "#67e8f9" },
  pinterest: { bg: "#6b1c23", text: "#fda4af" },
};
const DEFAULT_COLOR = { bg: "#1a1a1a", text: "#a3a3a3" };

function getColor(platform: string) {
  return PLATFORM_COLORS[platform] || DEFAULT_COLOR;
}

// ── Calendar rendering ───────────────────────────────────────────────

let currentYear = 0;
let currentMonth = 0;
let calendarData: CalendarData | null = null;

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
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

    html += `<div class="day-cell${isToday ? " today" : ""}">`;
    html += `<div class="day-num${isToday ? " today-num" : ""}">${day}</div>`;

    const maxShow = 3;
    for (let i = 0; i < Math.min(posts.length, maxShow); i++) {
      const p = posts[i];
      const platform = p.platforms[0] || "unknown";
      const color = getColor(platform);
      const label = p.text
        ? p.text.substring(0, 30) + (p.text.length > 30 ? "\u2026" : "")
        : "(no text)";
      const dotClass =
        p.status === "draft" ? "dot-draft" :
        p.status === "scheduled" ? "dot-scheduled" : "dot-published";

      html += `<div class="event" data-id="${p.id}" data-date="${dateStr}" style="background:${color.bg};color:${color.text}">`;
      html += `<span class="event-dot ${dotClass}"></span>${label}`;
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
      const text = p.text
        ? p.text.substring(0, 120) + (p.text.length > 120 ? "…" : "")
        : "(no text)";
      const platforms = p.platforms.map(
        (pl) => `<span class="agenda-platform">${pl}</span>`,
      ).join("");

      html += `<div class="agenda-event" data-id="${p.id}" data-date="${dateStr}">`;
      html += `<div class="agenda-event-time">${p.time || "--:--"}</div>`;
      html += `<div class="agenda-event-body">`;
      html += `<div class="agenda-event-text">${text}</div>`;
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

function rerender() {
  renderGrid();
  renderAgenda();
}

function prevMonth() {
  currentMonth--;
  if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  rerender();
}

function nextMonth() {
  currentMonth++;
  if (currentMonth > 11) { currentMonth = 0; currentYear++; }
  rerender();
}

function goToday() {
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  rerender();
}

// ── Detail panel ─────────────────────────────────────────────────────

async function showDetail(post: CalendarPost, date: string) {
  const overlay = document.getElementById("detail-overlay")!;
  const textEl = document.getElementById("detail-text")!;
  const timeEl = document.getElementById("detail-time")!;
  const metaEl = document.getElementById("detail-meta")!;

  overlay.classList.add("visible");
  timeEl.textContent = post.time ? `${date} at ${post.time}` : date;
  textEl.textContent = post.text || "Loading\u2026";

  metaEl.innerHTML = [
    ...post.platforms.map((p) => `<span class="badge badge-platform">${p}</span>`),
    `<span class="badge badge-status badge-${post.status}">${post.status}</span>`,
  ].join("");

  try {
    const result = await callServerTool<ToolResultParams>("get_post", { post_id: post.id });
    const tc = result.content?.find((c) => c.type === "text");
    if (tc && typeof tc.text === "string") {
      try {
        const full = JSON.parse(tc.text) as { text?: string; content?: { text?: string } };
        textEl.textContent = full.text || full.content?.text || post.text;
      } catch {
        textEl.textContent = tc.text;
      }
    }
  } catch (err) {
    console.error("Failed to fetch post details:", err);
  }
}

document.getElementById("close-detail")!.addEventListener("click", () => {
  document.getElementById("detail-overlay")!.classList.remove("visible");
});
document.getElementById("detail-overlay")!.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) {
    document.getElementById("detail-overlay")!.classList.remove("visible");
  }
});

document.getElementById("btn-prev")!.addEventListener("click", prevMonth);
document.getElementById("btn-next")!.addEventListener("click", nextMonth);
document.getElementById("btn-today")!.addEventListener("click", goToday);

// ── Init ─────────────────────────────────────────────────────────────

function initFromData(data: CalendarData) {
  calendarData = data;

  if (data.dateRange.from) {
    const parts = data.dateRange.from.split("-");
    currentYear = parseInt(parts[0], 10);
    currentMonth = parseInt(parts[1], 10) - 1;
  } else {
    const now = new Date();
    currentYear = now.getFullYear();
    currentMonth = now.getMonth();
  }

  document.getElementById("loading")!.style.display = "none";
  document.getElementById("calendar-wrapper")!.style.display = "block";
  rerender();
}

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

onToolResult((raw) => {
  const params = (raw ?? {}) as ToolResultParams;
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const data = JSON.parse(tc.text) as CalendarData;
      if (data.calendar) { initFromData(data); return; }
    } catch { /* not JSON */ }
  }

  if (params.structuredContent) {
    const data = params.structuredContent as CalendarData;
    if (data.calendar) { initFromData(data); return; }
  }

  document.getElementById("loading")!.innerHTML =
    "No calendar data received. Ask the assistant to show your calendar.";
});

connect({ appInfo: { name: "Antwork Calendar", version: "1.0.0" } });
