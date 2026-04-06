// Lightweight MCP App — implements the postMessage JSON-RPC protocol directly
// instead of pulling in the full @modelcontextprotocol/ext-apps SDK (~360KB).

// ── MCP App Protocol ─────────────────────────────────────────────────

let _reqId = 0;
const _pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();
let _ontoolresult: ((result: any) => void) | null = null;

function send(msg: Record<string, unknown>) {
  window.parent.postMessage(msg, "*");
}

function sendRequest(method: string, params?: Record<string, unknown>): Promise<any> {
  const id = ++_reqId;
  return new Promise((resolve, reject) => {
    _pending.set(id, { resolve, reject });
    send({ jsonrpc: "2.0", id, method, params });
  });
}

function sendNotification(method: string, params?: Record<string, unknown>) {
  send({ jsonrpc: "2.0", method, params });
}

window.addEventListener("message", (e) => {
  const msg = e.data;
  if (!msg || msg.jsonrpc !== "2.0") return;

  // Response to our request
  if ("id" in msg && _pending.has(msg.id)) {
    const p = _pending.get(msg.id)!;
    _pending.delete(msg.id);
    if (msg.error) p.reject(msg.error);
    else p.resolve(msg.result);
    return;
  }

  // Request from host (needs a response)
  if ("id" in msg && "method" in msg) {
    if (msg.method === "ui/initialize") {
      send({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          appInfo: { name: "Antwork Calendar", version: "1.0.0" },
        },
      });
    } else if (msg.method === "ui/teardown") {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    } else {
      // Unknown request — respond with empty result
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
    return;
  }

  // Notification from host
  if ("method" in msg && !("id" in msg)) {
    if (msg.method === "ui/notifications/tool-result" && _ontoolresult) {
      _ontoolresult(msg.params);
    }
  }
});

function connect() {
  // Signal readiness — host will send ui/initialize
  sendNotification("ui/notifications/ready");
}

async function callServerTool(name: string, args: Record<string, unknown> = {}): Promise<any> {
  return sendRequest("tools/call", { name, arguments: args });
}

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

function prevMonth() {
  currentMonth--;
  if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  renderGrid();
}

function nextMonth() {
  currentMonth++;
  if (currentMonth > 11) { currentMonth = 0; currentYear++; }
  renderGrid();
}

function goToday() {
  const now = new Date();
  currentYear = now.getFullYear();
  currentMonth = now.getMonth();
  renderGrid();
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
    const result = await callServerTool("get_post", { post_id: post.id });
    const tc = result?.content?.find((c: { type: string }) => c.type === "text");
    if (tc && "text" in tc) {
      try {
        const full = JSON.parse(tc.text);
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
  renderGrid();
}

_ontoolresult = (params: any) => {
  const tc = params?.content?.find((c: { type: string }) => c.type === "text");
  if (tc && "text" in tc) {
    try {
      const data: CalendarData = JSON.parse(tc.text);
      if (data.calendar) { initFromData(data); return; }
    } catch { /* not JSON */ }
  }

  if (params?.structuredContent) {
    const data = params.structuredContent as CalendarData;
    if (data.calendar) { initFromData(data); return; }
  }

  document.getElementById("loading")!.innerHTML =
    "No calendar data received. Ask the assistant to show your calendar.";
};

connect();
