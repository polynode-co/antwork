import { App } from "@modelcontextprotocol/ext-apps";
import { Calendar } from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";

// Platform → color mapping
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

// ── MCP App ──────────────────────────────────────────────────────────

const app = new App({ name: "Antwork Calendar", version: "1.0.0" });

let calendar: Calendar | null = null;
let calendarData: CalendarData | null = null;

function getPrimaryPlatform(platforms: string[]): string {
  return platforms[0] || "unknown";
}

function getColor(platform: string) {
  return PLATFORM_COLORS[platform] || DEFAULT_COLOR;
}

function statusDotClass(status: string): string {
  if (status === "draft") return "dot-draft";
  if (status === "scheduled") return "dot-scheduled";
  return "dot-published";
}

function renderCalendar(data: CalendarData) {
  calendarData = data;
  const container = document.getElementById("calendar-container")!;
  container.innerHTML = "";

  // Convert data to FullCalendar events
  const events = Object.entries(data.calendar).flatMap(([date, posts]) =>
    posts.map((post) => {
      const platform = getPrimaryPlatform(post.platforms);
      const color = getColor(platform);
      const label = post.text
        ? post.text.substring(0, 40) + (post.text.length > 40 ? "..." : "")
        : "(no text)";

      return {
        id: post.id,
        title: label,
        start: post.time ? `${date}T${post.time}` : date,
        backgroundColor: color.bg,
        textColor: color.text,
        extendedProps: { post, date },
      };
    })
  );

  // Determine initial date from data range
  const initialDate = data.dateRange.from || undefined;

  calendar = new Calendar(container, {
    plugins: [dayGridPlugin],
    initialView: "dayGridMonth",
    initialDate,
    events,
    headerToolbar: {
      left: "prev,next today",
      center: "title",
      right: "dayGridMonth,dayGridWeek",
    },
    height: "auto",
    dayMaxEvents: 3,
    eventClick: (info) => {
      const post = info.event.extendedProps.post as CalendarPost;
      const date = info.event.extendedProps.date as string;
      showDetail(post, date);
    },
    eventContent: (arg) => {
      const post = arg.event.extendedProps.post as CalendarPost;
      const dotClass = statusDotClass(post.status);
      return {
        html: `<span class="event-dot ${dotClass}"></span>${arg.event.title}`,
      };
    },
  });

  calendar.render();
}

// ── Detail panel ─────────────────────────────────────────────────────

async function showDetail(post: CalendarPost, date: string) {
  const overlay = document.getElementById("detail-overlay")!;
  const textEl = document.getElementById("detail-text")!;
  const timeEl = document.getElementById("detail-time")!;
  const metaEl = document.getElementById("detail-meta")!;

  // Show overlay with preview data first
  overlay.classList.add("visible");
  timeEl.textContent = post.time ? `${date} at ${post.time}` : date;
  textEl.textContent = post.text || "Loading full post...";

  metaEl.innerHTML = [
    ...post.platforms.map(
      (p) => `<span class="badge badge-platform">${p}</span>`
    ),
    `<span class="badge badge-status badge-${post.status}">${post.status}</span>`,
  ].join("");

  // Fetch full post via MCP tool
  try {
    const result = await app.callServerTool({
      name: "get_post",
      arguments: { post_id: post.id },
    });

    const textContent = result.content?.find(
      (c: { type: string }) => c.type === "text"
    );
    if (textContent && "text" in textContent) {
      try {
        const fullPost = JSON.parse(textContent.text);
        textEl.textContent = fullPost.text || fullPost.content?.text || post.text;
        // Update platforms/status if available
        const platforms = fullPost.platforms || post.platforms;
        const status = fullPost.status || post.status;
        metaEl.innerHTML = [
          ...platforms.map(
            (p: string) => `<span class="badge badge-platform">${p}</span>`
          ),
          `<span class="badge badge-status badge-${status}">${status}</span>`,
        ].join("");
      } catch {
        // Text wasn't JSON, use as-is
        textEl.textContent = textContent.text;
      }
    }
  } catch (err) {
    console.error("Failed to fetch post details:", err);
  }
}

// Close detail panel
document.getElementById("close-detail")!.addEventListener("click", () => {
  document.getElementById("detail-overlay")!.classList.remove("visible");
});

document.getElementById("detail-overlay")!.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) {
    document.getElementById("detail-overlay")!.classList.remove("visible");
  }
});

// ── MCP communication ────────────────────────────────────────────────

app.ontoolresult = (result) => {
  // Parse the tool result — get_calendar returns { calendar, dateRange, totalPosts }
  const textContent = result.content?.find(
    (c: { type: string }) => c.type === "text"
  );

  if (textContent && "text" in textContent) {
    try {
      const data: CalendarData = JSON.parse(textContent.text);
      if (data.calendar) {
        renderCalendar(data);
        return;
      }
    } catch {
      // not JSON
    }
  }

  // If we got structuredContent, try that
  if (result.structuredContent) {
    const data = result.structuredContent as unknown as CalendarData;
    if (data.calendar) {
      renderCalendar(data);
      return;
    }
  }

  // Fallback: show error
  const container = document.getElementById("calendar-container")!;
  container.innerHTML =
    '<div class="loading">No calendar data received. Ask the assistant to show your calendar.</div>';
};

// Connect to the host
app.connect();
