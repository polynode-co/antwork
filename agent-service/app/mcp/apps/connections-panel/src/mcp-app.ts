// Antwork connections-panel MCP App. Renders connection state for every
// supported social platform with a Connect button (opens OAuth in a new tab).
//
// Wired to two tools:
//   - get_connection_urls    → primary launch payload (urls + connected lists)
//   - list_social_accounts   → fallback / refresh status
//
// After the user finishes OAuth in a separate tab, the panel polls
// list_social_accounts via the bridge so the badges flip without a manual
// reload.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool } from "../../_shared/ui-bridge";

interface ToolResultParams {
  content?: Array<{ type: "text"; text?: string } | { type: string; [k: string]: unknown }>;
  structuredContent?: unknown;
}

interface SocialAccount {
  id?: string;
  platform: string;
  accountName?: string;
  accountHandle?: string;
  tokenHealthStatus?: string; // "healthy" | "needs_reauth" | …
}

interface ConnectionUrlsPayload {
  connectionUrls?: Record<string, string>;
  alreadyConnected?: string[];
  notConnected?: string[];
}

const PLATFORMS = [
  "linkedin",
  "x",
  "facebook",
  "instagram",
  "threads",
  "youtube",
  "tiktok",
  "pinterest",
] as const;

type Platform = (typeof PLATFORMS)[number];

const PLATFORM_LABEL: Record<Platform, string> = {
  linkedin: "LinkedIn",
  x: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  threads: "Threads",
  youtube: "YouTube",
  tiktok: "TikTok",
  pinterest: "Pinterest",
};

const PLATFORM_INITIAL: Record<Platform, string> = {
  linkedin: "in",
  x: "X",
  facebook: "f",
  instagram: "ig",
  threads: "@",
  youtube: "yt",
  tiktok: "tt",
  pinterest: "P",
};

let urls: Record<string, string> = {};
let accounts: SocialAccount[] = [];
let pollTimer: number | null = null;
let didInitialFetch = false;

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

// ── Payload extraction ───────────────────────────────────────────────

function readStructured(raw: unknown): Record<string, unknown> | null {
  const params = (raw ?? {}) as ToolResultParams;
  if (params.structuredContent && typeof params.structuredContent === "object") {
    return params.structuredContent as Record<string, unknown>;
  }
  if (params.content) {
    for (const block of params.content) {
      if (block.type === "text" && typeof (block as { text?: string }).text === "string") {
        try {
          return JSON.parse((block as { text: string }).text) as Record<string, unknown>;
        } catch {
          /* not JSON */
        }
      }
    }
  }
  return null;
}

function ingestPayload(raw: unknown): { hadAccounts: boolean } {
  const sc = readStructured(raw);
  if (!sc) return { hadAccounts: false };

  if (sc.connectionUrls && typeof sc.connectionUrls === "object") {
    const p = sc as ConnectionUrlsPayload;
    urls = (p.connectionUrls ?? {}) as Record<string, string>;
  }

  if (Array.isArray((sc as { accounts?: SocialAccount[] }).accounts)) {
    accounts = (sc as { accounts: SocialAccount[] }).accounts;
    return { hadAccounts: true };
  }

  // get_connection_urls only gives platform names — synthesize stub rows so we
  // still render a "connected" state when accounts haven't been fetched.
  if (Array.isArray((sc as { alreadyConnected?: string[] }).alreadyConnected) && accounts.length === 0) {
    const connected = (sc as { alreadyConnected: string[] }).alreadyConnected;
    accounts = connected.map((p) => ({ platform: p }));
  }
  return { hadAccounts: false };
}

function findAccount(platform: Platform): SocialAccount | undefined {
  return accounts.find((a) => a.platform === platform);
}

// ── Rendering ────────────────────────────────────────────────────────

function statusBadge(account: SocialAccount | undefined): HTMLElement {
  if (!account) {
    return el("span", { class: "badge disconnected" }, "Not connected");
  }
  if (account.tokenHealthStatus && account.tokenHealthStatus !== "healthy") {
    return el("span", { class: "badge warn" }, "Reconnect");
  }
  return el("span", { class: "badge connected" }, "Connected");
}

function actionButton(platform: Platform, account: SocialAccount | undefined): HTMLElement {
  const needsConnect = !account || (account.tokenHealthStatus && account.tokenHealthStatus !== "healthy");
  if (!needsConnect) {
    const btn = el("button", { class: "btn" }, "Connected") as HTMLButtonElement;
    btn.disabled = true;
    return btn;
  }
  const url = urls[platform];
  const label = !account ? "Connect" : "Reconnect";
  if (!url) {
    const btn = el("button", { class: "btn primary" }, label) as HTMLButtonElement;
    btn.disabled = true;
    btn.title = "Connection URL unavailable.";
    return btn;
  }
  const btn = el("a", {
    class: "btn primary",
    href: url,
    target: "_blank",
    rel: "noopener noreferrer",
  }, label);
  btn.addEventListener("click", () => {
    // OAuth tab just opened — start polling for the token to land.
    startPolling();
  });
  return btn;
}

function renderRow(platform: Platform): HTMLElement {
  const account = findAccount(platform);
  const row = el("div", { class: "row" });

  row.appendChild(el("div", { class: "icon" }, PLATFORM_INITIAL[platform]));

  const info = el("div", { class: "info" });
  info.appendChild(el("div", { class: "name" }, PLATFORM_LABEL[platform]));
  if (account) {
    const handle = account.accountHandle || account.accountName || "";
    if (handle) {
      info.appendChild(el("div", { class: "sub" }, handle));
    }
  }
  row.appendChild(info);

  row.appendChild(statusBadge(account));
  row.appendChild(actionButton(platform, account));

  return row;
}

function renderAll() {
  const list = $("list");
  list.innerHTML = "";
  for (const p of PLATFORMS) {
    list.appendChild(renderRow(p));
  }
  const connectedCount = PLATFORMS.filter((p) => {
    const a = findAccount(p);
    return a && (!a.tokenHealthStatus || a.tokenHealthStatus === "healthy");
  }).length;
  $("count").textContent = connectedCount === 0
    ? "0 connected"
    : connectedCount === 1
      ? "1 connected"
      : `${connectedCount} connected`;
}

// ── Actions ──────────────────────────────────────────────────────────

async function refreshAccounts() {
  try {
    const result = await callServerTool<unknown>("list_social_accounts", {});
    ingestPayload(result);
    renderAll();
  } catch (err) {
    console.error("[antwork connections] refresh failed:", err);
  }
}

function startPolling() {
  if (pollTimer !== null) return;
  let ticks = 0;
  pollTimer = window.setInterval(async () => {
    ticks++;
    await refreshAccounts();
    // Poll every 5s for up to 2 minutes — covers the typical OAuth tab dance.
    if (ticks >= 24) {
      stopPolling();
    }
  }, 5000);
}

function stopPolling() {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

// ── Wire up ──────────────────────────────────────────────────────────

$("btn-refresh").addEventListener("click", () => {
  void refreshAccounts();
});

onToolResult((raw) => {
  const { hadAccounts } = ingestPayload(raw);
  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderAll();

  // If the panel was launched from a tool result that only carries connection
  // URLs (no account list), fetch the accounts so badges aren't stuck on
  // "Not connected".
  if (!hadAccounts && !didInitialFetch) {
    didInitialFetch = true;
    void refreshAccounts();
  }
});

connect({ appInfo: { name: "Antwork Social Connections", version: "1.0.0" } });
