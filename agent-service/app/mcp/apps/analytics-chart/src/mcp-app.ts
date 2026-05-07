// Antwork analytics-chart MCP App. Hand-rolled SVG line chart for the two
// time-series tools: get_engagement_history (workspace-wide daily metrics) and
// get_post_history (per-post day-by-day metrics). One UI handles both because
// the underlying shape is the same — a series of `{date, [metric]: number}` rows
// optionally split per platform.
//
// `get_performance` is intentionally not wired here: it returns lifetime
// per-post totals, which is a different visualization (leaderboard / bar
// chart) and would only confuse a single-chart UI.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool } from "../../_shared/ui-bridge";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";

const wsHeader = mountWorkspaceHeader({
  // Per-post charts can't follow a workspace switch (the post id
  // belongs to the previous workspace), so we always fall back to
  // workspace-wide engagement history. The server picks the default
  // window for days_back.
  onWorkspaceChange: async (id) => {
    $("wrapper").style.display = "none";
    $("loading").style.display = "block";
    $("loading").textContent = "Loading…";
    try {
      const result = await callServerTool<unknown>("get_engagement_history", {
        workspace_id: id,
      });
      applyResult(result);
    } catch (err) {
      console.error("[antwork analytics] refetch failed:", err);
      $("loading").textContent = "Couldn't load analytics for this workspace.";
    }
  },
});

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

type Metric = "likes" | "comments" | "shares" | "impressions";
const METRICS: Metric[] = ["likes", "comments", "shares", "impressions"];

interface DayPoint {
  date: string;
  /** Platform → metric → value. "_total" key holds the cross-platform sum. */
  perPlatform: Record<string, Partial<Record<Metric, number>>>;
}

const PLATFORM_COLORS: Record<string, string> = {
  _total: "#FF6D1F",
  linkedin: "#60a5fa",
  x: "#94a3b8",
  facebook: "#a5b4fc",
  instagram: "#f472b6",
  threads: "#cbd5e1",
  tiktok: "#67e8f9",
  youtube: "#fca5a5",
  pinterest: "#fda4af",
};

const PLATFORM_LABEL: Record<string, string> = {
  _total: "Total",
  linkedin: "LinkedIn",
  x: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  threads: "Threads",
  tiktok: "TikTok",
  youtube: "YouTube",
  pinterest: "Pinterest",
};

let series: DayPoint[] = [];
let platforms: string[] = []; // platforms with any non-zero data
let activeMetric: Metric = "impressions";
let activeFilter: string = "_total";
let titleText = "Engagement";

// ── DOM helpers ──────────────────────────────────────────────────────

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function el(tag: string, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) {
    if (typeof c === "string") e.appendChild(document.createTextNode(c));
    else e.appendChild(c);
  }
  return e;
}

function svgEl(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function fmtNum(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "k";
  return String(Math.round(n));
}

function fmtDate(iso: string, short = true): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, short ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

// ── Data extraction ──────────────────────────────────────────────────

interface EngagementHistoryShape {
  series?: Array<{
    date: string;
    platforms?: Record<string, Partial<Record<Metric, number>>>;
    totals?: Partial<Record<Metric, number>>;
  }>;
  rangeTotals?: Partial<Record<Metric, number>>;
  platforms?: string[];
}

interface PostHistoryShape {
  history?: Array<{
    date: string;
    cumulative?: Record<string, Partial<Record<Metric, number>>>;
    deltas?: Record<string, Partial<Record<Metric, number>>>;
  }>;
}

function fromEngagementHistory(d: EngagementHistoryShape): DayPoint[] {
  const out: DayPoint[] = [];
  for (const row of d.series || []) {
    const perPlatform: DayPoint["perPlatform"] = { ...row.platforms };
    if (row.totals) perPlatform._total = row.totals;
    out.push({ date: row.date, perPlatform });
  }
  return out;
}

function fromPostHistory(d: PostHistoryShape): DayPoint[] {
  const out: DayPoint[] = [];
  for (const row of d.history || []) {
    // Use deltas (engagement earned that day). Fall back to cumulative if no deltas.
    const source = row.deltas || row.cumulative || {};
    const perPlatform: DayPoint["perPlatform"] = {};
    let total: Partial<Record<Metric, number>> = {};
    for (const [p, m] of Object.entries(source)) {
      perPlatform[p] = m;
      for (const k of METRICS) total[k] = (total[k] || 0) + (m[k] || 0);
    }
    perPlatform._total = total;
    out.push({ date: row.date, perPlatform });
  }
  return out;
}

function looksLikeEngagementHistory(o: unknown): o is EngagementHistoryShape {
  return !!o && typeof o === "object" && Array.isArray((o as { series?: unknown }).series);
}

function looksLikePostHistory(o: unknown): o is PostHistoryShape {
  return !!o && typeof o === "object" && Array.isArray((o as { history?: unknown }).history);
}

function extractSeries(raw: unknown): { points: DayPoint[]; mode: "workspace" | "post"; workspaceId?: string } | null {
  const params = (raw ?? {}) as ToolResultParams;
  const candidates: unknown[] = [];
  if (params.structuredContent) candidates.push(params.structuredContent);
  for (const block of params.content || []) {
    if (block.type === "text" && typeof block.text === "string") {
      try { candidates.push(JSON.parse(block.text)); } catch { /* not JSON */ }
    }
  }
  for (const c of candidates) {
    const wid = (c as { workspaceId?: string })?.workspaceId;
    if (looksLikeEngagementHistory(c)) {
      const points = fromEngagementHistory(c);
      if (points.length > 0) return { points, mode: "workspace", workspaceId: wid };
    }
    if (looksLikePostHistory(c)) {
      const points = fromPostHistory(c);
      if (points.length > 0) return { points, mode: "post", workspaceId: wid };
    }
  }
  return null;
}

// ── Chart rendering ──────────────────────────────────────────────────

function valueAt(p: DayPoint, platform: string, metric: Metric): number {
  return p.perPlatform[platform]?.[metric] ?? 0;
}

function rangeTotal(metric: Metric, platform: string): number {
  return series.reduce((sum, p) => sum + valueAt(p, platform, metric), 0);
}

function detectPlatforms(): string[] {
  const seen = new Set<string>();
  for (const p of series) {
    for (const k of Object.keys(p.perPlatform)) {
      if (k === "_total") continue;
      // Only include if there's at least one non-zero value across the range
      const hasValue = METRICS.some((m) => (p.perPlatform[k]?.[m] ?? 0) > 0);
      if (hasValue) seen.add(k);
    }
  }
  return Array.from(seen).sort();
}

function renderStats() {
  // Metric switcher in the header (small mono pills).
  const metrics = $("metrics");
  metrics.innerHTML = "";
  for (const m of METRICS) {
    const pill = el(
      "button",
      { class: "metric-pill" + (m === activeMetric ? " active" : "") },
      m,
    );
    pill.addEventListener("click", () => {
      activeMetric = m;
      renderStats();
      renderChart();
    });
    metrics.appendChild(pill);
  }

  // KPI strip — TOTAL, AVG/POST, BEST DAY, TOP PLATFORM.
  const kpis = $("kpis");
  kpis.innerHTML = "";

  const total = rangeTotal(activeMetric, activeFilter);
  const days = series.length || 1;
  const avg = Math.round(total / days);

  // Best day — pick the day with the highest value for the active metric/filter.
  let bestIdx = 0;
  let bestVal = -1;
  series.forEach((p, i) => {
    const v = valueAt(p, activeFilter, activeMetric);
    if (v > bestVal) { bestVal = v; bestIdx = i; }
  });
  const bestDate = series[bestIdx]?.date
    ? new Date(series[bestIdx].date)
    : null;
  const bestLabel = bestDate
    ? bestDate.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase()
    : "—";
  const bestSub = bestDate
    ? `${fmtNum(bestVal)} ${activeMetric}`
    : "no data";

  // Top platform — biggest share of total impressions across the full range.
  let topPlat: string | null = null;
  let topPlatVal = -1;
  for (const plat of platforms) {
    const v = rangeTotal(activeMetric, plat);
    if (v > topPlatVal) { topPlatVal = v; topPlat = plat; }
  }
  const topPlatPct = total > 0 && topPlatVal > 0 ? Math.round((topPlatVal / total) * 100) : 0;

  const k1 = el("div", { class: "kpi" });
  k1.appendChild(el("div", { class: "kpi-label" }, "TOTAL"));
  k1.appendChild(el("div", { class: "kpi-value" }, fmtNum(total)));
  k1.appendChild(el("div", { class: "kpi-delta" }, `${days} day${days === 1 ? "" : "s"}`));
  kpis.appendChild(k1);

  const k2 = el("div", { class: "kpi" });
  k2.appendChild(el("div", { class: "kpi-label" }, "AVG / DAY"));
  k2.appendChild(el("div", { class: "kpi-value" }, fmtNum(avg)));
  k2.appendChild(el("div", { class: "kpi-delta" }, activeMetric));
  kpis.appendChild(k2);

  const k3 = el("div", { class: "kpi accent" });
  k3.appendChild(el("div", { class: "kpi-label" }, "BEST DAY"));
  k3.appendChild(el("div", { class: "kpi-value" }, bestLabel));
  k3.appendChild(el("div", { class: "kpi-delta" }, bestSub));
  kpis.appendChild(k3);

  if (platforms.length > 0) {
    const k4 = el("div", { class: "kpi" });
    k4.appendChild(el("div", { class: "kpi-label" }, "TOP PLATFORM"));
    k4.appendChild(el("div", { class: "kpi-value" }, topPlat ? (PLATFORM_LABEL[topPlat] || topPlat) : "—"));
    k4.appendChild(el("div", { class: "kpi-delta" }, topPlatPct > 0 ? `${topPlatPct}% of reach` : "—"));
    kpis.appendChild(k4);
  }
}

function renderToolbar() {
  const tb = $("toolbar");
  tb.innerHTML = "";
  const opts = ["_total", ...platforms];
  if (opts.length <= 1) return; // only "Total" — nothing to switch
  for (const p of opts) {
    const pill = el("button",
      { class: "pill" + (p === activeFilter ? " active" : "") },
      PLATFORM_LABEL[p] || p,
    );
    pill.addEventListener("click", () => {
      activeFilter = p;
      renderToolbar();
      renderStats();
      renderChart();
    });
    tb.appendChild(pill);
  }
}

function renderChart() {
  const svg = document.getElementById("chart") as unknown as SVGSVGElement;
  while (svg.firstChild) svg.removeChild(svg.firstChild);

  if (series.length === 0) return;

  const width = 600;
  const height = 260;
  const pad = { left: 44, right: 14, top: 14, bottom: 28 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const values = series.map((p) => valueAt(p, activeFilter, activeMetric));
  const maxV = Math.max(1, ...values);
  // Round max up to a nicer tick — power of 10 or half/double.
  const niceMax = niceCeil(maxV);

  // X positions (evenly spaced).
  const xAt = (i: number) =>
    pad.left + (series.length === 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
  const yAt = (v: number) => pad.top + innerH - (v / niceMax) * innerH;

  // Y gridlines + tick labels (5 levels).
  for (let i = 0; i <= 4; i++) {
    const v = (niceMax * i) / 4;
    const y = pad.top + innerH - (i / 4) * innerH;
    svg.appendChild(svgEl("line", { class: "grid-line", x1: pad.left, x2: width - pad.right, y1: y, y2: y }));
    const t = svgEl("text", { class: "axis-tick", x: pad.left - 6, y: y + 3, "text-anchor": "end" });
    t.textContent = fmtNum(v);
    svg.appendChild(t);
  }

  // X axis tick labels (start, mid, end if there are enough points).
  const idxs = series.length <= 1
    ? [0]
    : series.length <= 3
      ? series.map((_, i) => i)
      : [0, Math.floor((series.length - 1) / 2), series.length - 1];
  for (const i of idxs) {
    const t = svgEl("text", {
      class: "axis-tick",
      x: xAt(i),
      y: height - pad.bottom + 14,
      "text-anchor": i === 0 ? "start" : i === series.length - 1 ? "end" : "middle",
    });
    t.textContent = fmtDate(series[i].date);
    svg.appendChild(t);
  }

  // Build the line path + area path.
  let linePath = "";
  let areaPath = "";
  series.forEach((p, i) => {
    const v = valueAt(p, activeFilter, activeMetric);
    const x = xAt(i);
    const y = yAt(v);
    linePath += (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
  });
  if (series.length > 1) {
    const firstX = xAt(0);
    const lastX = xAt(series.length - 1);
    const baseline = pad.top + innerH;
    areaPath = `M${firstX.toFixed(1)},${baseline}` +
      series.map((p, i) => "L" + xAt(i).toFixed(1) + "," + yAt(valueAt(p, activeFilter, activeMetric)).toFixed(1)).join("") +
      `L${lastX.toFixed(1)},${baseline}Z`;
  }

  const color = PLATFORM_COLORS[activeFilter] || PLATFORM_COLORS._total;
  if (areaPath) svg.appendChild(svgEl("path", { class: "series-area", d: areaPath, fill: color }));
  svg.appendChild(svgEl("path", { class: "series-line", d: linePath, stroke: color }));

  // Dots (only if not too dense)
  if (series.length <= 16) {
    series.forEach((p, i) => {
      const v = valueAt(p, activeFilter, activeMetric);
      svg.appendChild(svgEl("circle", {
        class: "series-dot",
        cx: xAt(i),
        cy: yAt(v),
        r: 3,
        fill: color,
      }));
    });
  }

  renderLegend();
}

function renderLegend() {
  const legend = $("legend");
  legend.innerHTML = "";
  const color = PLATFORM_COLORS[activeFilter] || PLATFORM_COLORS._total;
  const total = rangeTotal(activeMetric, activeFilter);
  const item = el("span", { class: "legend-item" });
  item.appendChild(el("span", { class: "legend-swatch", style: `background:${color}` }));
  item.appendChild(document.createTextNode(
    `${PLATFORM_LABEL[activeFilter] || activeFilter} · ${activeMetric} · ${fmtNum(total)} over ${series.length} day${series.length === 1 ? "" : "s"}`,
  ));
  legend.appendChild(item);
}

function niceCeil(v: number): number {
  if (v <= 1) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  const f = v / base;
  let mult: number;
  if (f <= 1) mult = 1;
  else if (f <= 2) mult = 2;
  else if (f <= 5) mult = 5;
  else mult = 10;
  return mult * base;
}

// ── Apply data ───────────────────────────────────────────────────────

function applyData(points: DayPoint[], mode: "workspace" | "post") {
  series = points;
  platforms = detectPlatforms();
  activeFilter = "_total";

  // Choose default metric: prefer impressions, then likes.
  const totals = METRICS.map((m) => ({ m, t: rangeTotal(m, "_total") }));
  const best = totals.find((x) => x.m === "impressions" && x.t > 0)
    || totals.find((x) => x.t > 0)
    || totals[0];
  activeMetric = best.m;

  titleText = mode === "post" ? "Post engagement (per day)" : "Workspace engagement";
  $("title").textContent = titleText;
  $("range").textContent = series.length > 0
    ? `${fmtDate(series[0].date)} → ${fmtDate(series[series.length - 1].date)}`
    : "";

  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderStats();
  renderToolbar();
  renderChart();
}

// ── Wire to bridge ───────────────────────────────────────────────────

function applyResult(raw: unknown) {
  const found = extractSeries(raw);
  if (!found || found.points.length === 0) {
    $("wrapper").style.display = "none";
    $("loading").style.display = "block";
    $("loading").textContent = "No engagement data yet. Daily metrics start accumulating once your AI publishes posts and the daily rollup runs.";
    return;
  }
  if (found.workspaceId) wsHeader.setWorkspaceId(found.workspaceId);
  applyData(found.points, found.mode);
}

onToolResult(applyResult);

connect({ appInfo: { name: "Antwork Analytics", version: "1.0.0" } });
