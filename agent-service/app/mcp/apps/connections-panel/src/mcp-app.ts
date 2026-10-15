// Antwork connections-panel MCP App. One card: a meta strip, an attention
// band when a token is about to break publishing, the accounts grouped by
// platform, and a connect footer.
//
// The panel's job is the attention band. Everything healthy is deliberately
// quiet — no green badges, no per-row buttons — so accent colour appearing
// anywhere in the card always means "this one needs you".
//
// Wired to two tools:
//   - get_connection_urls    → primary launch payload (urls + connected lists)
//   - list_social_accounts   → fallback / refresh status
//
// After the user clicks Connect, the panel polls list_social_accounts via the
// bridge so the rows flip without a manual reload.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool, openLink, getHostCapabilities, reportUiError } from "../../_shared/ui-bridge";

interface ToolResultParams {
  content?: Array<{ type: "text"; text?: string } | { type: string; [k: string]: unknown }>;
  structuredContent?: unknown;
}

interface SocialAccount {
  id?: string;
  platform: string;
  accountName?: string;
  accountHandle?: string;
  accountType?: string;
  /** "healthy" | "expiring_soon" | "expired" | "needs_reconnection" */
  tokenHealthStatus?: string;
  /** ISO timestamp; absent on platforms whose tokens don't expire. */
  expiresAt?: string | null;
  profileImageUrl?: string;
  profileImageDataUrl?: string;
  reauthUrl?: string;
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

// Brand glyphs (Simple Icons paths, CC0). Rendered inside a 24×24 viewBox
// and tinted via currentColor on the wrapper.
const PLATFORM_SVG: Record<Platform, string> = {
  linkedin:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>',
  x:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  facebook:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/></svg>',
  instagram:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>',
  threads:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.781 3.631 2.695 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.749-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.27 8.073c.98-1.452 2.568-2.25 4.487-2.25h.044c3.21.02 5.122 1.985 5.319 5.392.043.018.082.04.123.057 1.605.704 2.781 1.766 3.4 3.073 1.075 2.272.879 5.945-1.713 8.43-1.83 1.755-3.964 2.526-7.07 2.527z"/></svg>',
  youtube:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
  tiktok:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>',
  pinterest:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.402.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.92-7.252 4.158 0 7.392 2.967 7.392 6.923 0 4.135-2.607 7.462-6.233 7.462-1.214 0-2.357-.629-2.748-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12.017 24c6.624 0 11.99-5.367 11.99-11.987C24.007 5.367 18.641.001 12.017.001z"/></svg>',
};

// Lucide-style outline glyphs (stroke = currentColor).
const ICON_ALERT =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
const ICON_UNPLUG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m19 5 3-3"/><path d="m2 22 3-3"/><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="M7.5 13.5 10 11"/><path d="M10.5 16.5 13 14"/><path d="m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z"/></svg>';
const ICON_DOTS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
const ICON_REFRESH =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M20.49 15a9 9 0 0 1-14.85 3.36L1 14"/></svg>';
const ICON_TRASH =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';

let urls: Record<string, string> = {};
let accounts: SocialAccount[] = [];
let workspaceName = "";
let pollTimer: number | null = null;
// Poll bookkeeping. The window is wall-clock, not a tick count: while the
// user is in the OAuth tab the host tab is hidden and the browser throttles
// timers to once a minute, so 24 "5-second" ticks stretched to ~13 minutes.
let pollDeadline = 0;
let pollGiveUp = 0;
let pollBaseline = "";
let didFetchAccounts = false;
let didFetchUrls = false;
// Flips true the moment we receive a real `accounts` payload from
// list_social_accounts. The iframe keeps the loading state up until then —
// rendering with empty-or-stubbed accounts produces a visible flash when the
// launching tool was get_connection_urls (which only knows platform names).
let hasAccountsResult = false;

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

function svgSpan(cls: string, markup: string): HTMLElement {
  const s = el("span", { class: cls });
  s.innerHTML = markup;
  return s;
}

function isKnownPlatform(p: string): p is Platform {
  return (PLATFORMS as readonly string[]).includes(p);
}

// ── Token health ─────────────────────────────────────────────────────

interface Health {
  warn: boolean;
  /** Mono label on the row's right edge. */
  label: string;
  /** Sentence fragment for the attention band's title. */
  headline: string;
  /** What the user loses if they ignore it. */
  consequence: string;
  /** Lower sorts first in the attention band — already broken beats expiring. */
  rank: number;
}

function daysUntil(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const days = Math.ceil((t - Date.now()) / 86_400_000);
  return days;
}

function healthOf(account: SocialAccount): Health {
  const status = account.tokenHealthStatus || "healthy";
  if (status === "expired" || status === "needs_reconnection") {
    return {
      warn: true,
      label: status === "expired" ? "expired" : "reconnect",
      headline: status === "expired" ? "token has expired" : "needs reconnecting",
      consequence: "Scheduled posts on this account are already failing.",
      rank: 0,
    };
  }
  if (status === "expiring_soon") {
    const days = daysUntil(account.expiresAt);
    // `expiring_soon` without a usable date still warns — the status is the
    // authority, the date only sharpens the wording.
    const hasDays = days !== null && days > 0;
    return {
      warn: true,
      label: hasDays ? `expires in ${days}d` : "expiring soon",
      headline: hasDays
        ? `expires in ${days} ${days === 1 ? "day" : "days"}`
        : "expires soon",
      consequence: "Scheduled posts on this account will fail after that.",
      rank: hasDays ? Math.min(days, 999) : 500,
    };
  }
  return { warn: false, label: "live", headline: "", consequence: "", rank: 9999 };
}

function accountLabel(account: SocialAccount): string {
  return account.accountHandle || account.accountName || "This account";
}

function kindLabel(account: SocialAccount): string {
  return account.accountType === "organization" ? "Company page" : "Personal profile";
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
          // error-reporting: log-only — probes a text block that may not be
          // JSON. A non-match is the normal case here.
        }
      }
    }
  }
  return null;
}

function ingestPayload(raw: unknown): { hadAccounts: boolean; hadUrls: boolean } {
  const sc = readStructured(raw);
  if (!sc) return { hadAccounts: false, hadUrls: false };

  // Every workspace-scoped result carries `activeWorkspace`; the meta strip
  // names the workspace so the panel can't be mistaken for another one's.
  const active = sc["activeWorkspace"] as { name?: string } | undefined;
  if (active && typeof active.name === "string" && active.name) {
    workspaceName = active.name;
  }

  let hadUrls = false;
  if (sc.connectionUrls && typeof sc.connectionUrls === "object") {
    const p = sc as ConnectionUrlsPayload;
    urls = (p.connectionUrls ?? {}) as Record<string, string>;
    hadUrls = Object.keys(urls).length > 0;
  }

  if (Array.isArray((sc as { accounts?: SocialAccount[] }).accounts)) {
    accounts = (sc as { accounts: SocialAccount[] }).accounts;
    hasAccountsResult = true;
    return { hadAccounts: true, hadUrls };
  }

  // get_connection_urls' `alreadyConnected` is platform names only — not real
  // account rows. We don't stub from it (the stubs flashed an avatar-less row
  // for a beat before the real fetch landed, which read as "no accounts").
  return { hadAccounts: false, hadUrls };
}

// Reveal the wrapper iff we have a real account list. Until then keep the
// loading state up so the user never sees an empty/stub "0 connected" panel.
function revealIfReady() {
  if (!hasAccountsResult) return;
  $("loading").style.display = "none";
  $("wrapper").style.display = "block";
  renderAll();
}

// ── OAuth handoff ────────────────────────────────────────────────────

/** Hand an OAuth URL to the host browser, falling back to the clipboard.
 *  Resolves to what actually happened so the caller can say so. */
async function handOffAuthUrl(url: string): Promise<"opened" | "copied" | "failed"> {
  if ("openLinks" in getHostCapabilities()) {
    try {
      await openLink(url);
      startPolling();
      return "opened";
    } catch (err) {
      // error-reporting: log-only — the host declined to open the OAuth link;
      // the clipboard fallback below is the documented path for that.
      console.warn("[antwork connections] ui/open-link failed:", err);
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    // error-reporting: log-only — clipboard is permission-gated in a sandbox.
    return "failed";
  }
}

function reauthUrlFor(account: SocialAccount): string | undefined {
  // Account-specific URL when the server gave us one; otherwise the generic
  // platform connect URL, which produces a fresh account but at least gets
  // the user moving.
  return account.reauthUrl || urls[account.platform];
}

// ── Row menu ─────────────────────────────────────────────────────────

interface OpenMenu {
  menu: HTMLElement;
  trigger: HTMLButtonElement;
  /** Set while a disconnect item is awaiting its confirming second click. */
  armTimer: number | null;
}

let openMenu: OpenMenu | null = null;

function closeMenu() {
  if (!openMenu) return;
  if (openMenu.armTimer !== null) window.clearTimeout(openMenu.armTimer);
  openMenu.menu.remove();
  openMenu.trigger.setAttribute("aria-expanded", "false");
  openMenu = null;
  document.removeEventListener("mousedown", onDocMouseDown, true);
  document.removeEventListener("keydown", onDocKeyDown, true);
}

function onDocMouseDown(e: MouseEvent) {
  if (!openMenu || !(e.target instanceof Node)) return;
  if (openMenu.menu.contains(e.target) || openMenu.trigger.contains(e.target)) return;
  closeMenu();
}

function onDocKeyDown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    e.stopPropagation();
    closeMenu();
  }
}

function menuItem(opts: {
  label: string;
  svg: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: (item: HTMLButtonElement) => void | Promise<void>;
}): HTMLButtonElement {
  const item = el("button", {
    class: "row-menu-item" + (opts.danger ? " danger" : ""),
    type: "button",
    role: "menuitem",
  }) as HTMLButtonElement;
  item.appendChild(svgSpan("", opts.svg).firstChild as Node);
  item.appendChild(el("span", {}, opts.label));
  if (opts.disabled) item.disabled = true;
  item.addEventListener("click", (e) => {
    e.stopPropagation();
    void opts.onClick(item);
  });
  return item;
}

function setItemLabel(item: HTMLButtonElement, label: string) {
  const span = item.querySelector("span:last-of-type");
  if (span) span.textContent = label;
}

function buildRowMenu(account: SocialAccount, row: HTMLElement) {
  const menu = el("div", { class: "row-menu", role: "menu" });

  const url = reauthUrlFor(account);
  const health = healthOf(account);
  menu.appendChild(
    menuItem({
      label: health.warn ? "Reconnect" : "Refresh token",
      svg: ICON_REFRESH,
      disabled: !url,
      onClick: async (item) => {
        if (!url) return;
        item.disabled = true;
        setItemLabel(item, "Opening…");
        const outcome = await handOffAuthUrl(url);
        setItemLabel(
          item,
          outcome === "opened"
            ? "Awaiting auth…"
            : outcome === "copied"
              ? "Link copied"
              : "Can't open here",
        );
        window.setTimeout(closeMenu, 1200);
      },
    }),
  );

  if (account.id) {
    menu.appendChild(
      menuItem({
        label: "Disconnect",
        svg: ICON_TRASH,
        danger: true,
        onClick: (item) => disconnectAccount(account, item),
      }),
    );
  }

  row.appendChild(menu);
  return menu;
}

function toggleRowMenu(account: SocialAccount, trigger: HTMLButtonElement, row: HTMLElement) {
  const wasOpen = openMenu?.trigger === trigger;
  closeMenu();
  if (wasOpen) return;

  const menu = buildRowMenu(account, row);
  trigger.setAttribute("aria-expanded", "true");
  openMenu = { menu, trigger, armTimer: null };
  flipMenuIfClipped(menu);
  requestAnimationFrame(() => {
    document.addEventListener("mousedown", onDocMouseDown, true);
    document.addEventListener("keydown", onDocKeyDown, true);
  });
}

/** Open upward when dropping down would run past the card's scroll edge.
 *  `#wrapper` is the scroll container, so a menu on one of the last rows is
 *  clipped rather than scrolled into view — the panel has to place it. */
function flipMenuIfClipped(menu: HTMLElement) {
  const scroller = $("wrapper");
  const menuBottom = menu.getBoundingClientRect().bottom;
  const scrollBottom = scroller.getBoundingClientRect().bottom;
  if (menuBottom <= scrollBottom) return;
  menu.style.top = "auto";
  menu.style.bottom = "calc(100% - 8px)";
}

async function disconnectAccount(account: SocialAccount, item: HTMLButtonElement) {
  if (!account.id || !openMenu) return;

  // First click arms; second click within ~4 s confirms. window.confirm() is
  // blocked by the MCP iframe sandbox so the affordance has to be inline.
  if (openMenu.armTimer === null) {
    item.classList.add("armed");
    setItemLabel(item, "Click again to confirm");
    openMenu.armTimer = window.setTimeout(() => {
      if (!openMenu) return;
      openMenu.armTimer = null;
      item.classList.remove("armed");
      setItemLabel(item, "Disconnect");
    }, 4000);
    return;
  }

  // Confirmed.
  window.clearTimeout(openMenu.armTimer);
  openMenu.armTimer = null;
  item.disabled = true;
  item.classList.remove("armed");
  setItemLabel(item, "Disconnecting…");
  try {
    await callServerTool<unknown>("disconnect_social_account", { account_id: account.id });
    // Optimistically drop the row; the next refresh will reconcile.
    accounts = accounts.filter((a) => a.id !== account.id);
    closeMenu();
    renderAll();
    void refreshAccounts();
  } catch (err) {
    reportUiError(err, "connections.disconnect_account");
    item.disabled = false;
    setItemLabel(item, "Disconnect");
  }
}

// ── Rendering ────────────────────────────────────────────────────────

function initialsFor(account: SocialAccount): string {
  const source = account.accountName || account.accountHandle || account.platform || "?";
  return source
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function avatarTile(account: SocialAccount): HTMLElement {
  const wrap = el("div", { class: "avatar" });
  const pic = el("div", { class: "avatar-pic" });
  const src = account.profileImageDataUrl || account.profileImageUrl;
  if (src) {
    const img = el("img", {
      src,
      alt: account.accountName || account.platform,
      referrerpolicy: "no-referrer",
    }) as HTMLImageElement;
    img.onerror = () => {
      pic.innerHTML = "";
      pic.appendChild(document.createTextNode(initialsFor(account)));
    };
    pic.appendChild(img);
  } else {
    pic.appendChild(document.createTextNode(initialsFor(account)));
  }
  wrap.appendChild(pic);

  if (isKnownPlatform(account.platform)) {
    const badge = el("div", { class: "avatar-badge" });
    badge.innerHTML = PLATFORM_SVG[account.platform];
    wrap.appendChild(badge);
  }
  return wrap;
}

function renderRow(account: SocialAccount): HTMLElement {
  const health = healthOf(account);
  const row = el("div", { class: "row" + (health.warn ? " warn" : "") });

  row.appendChild(el("div", { class: "health-bar" }));
  row.appendChild(avatarTile(account));

  const text = el("div", { class: "row-text" });
  text.appendChild(el("div", { class: "row-name" }, accountLabel(account)));
  text.appendChild(el("div", { class: "row-kind" }, kindLabel(account)));
  row.appendChild(text);

  row.appendChild(el("div", { class: "row-health" }, health.label));

  const more = el("button", {
    class: "row-more",
    type: "button",
    "aria-haspopup": "menu",
    "aria-expanded": "false",
    "aria-label": `Actions for ${accountLabel(account)}`,
  }) as HTMLButtonElement;
  more.innerHTML = ICON_DOTS;
  more.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleRowMenu(account, more, row);
  });
  row.appendChild(more);

  return row;
}

function renderAttention(warned: SocialAccount[]) {
  const host = $("attention");
  host.innerHTML = "";
  if (warned.length === 0) return;

  // Most urgent first: already-broken before expiring, soonest before latest.
  const [worst] = warned;
  const health = healthOf(worst);
  const platform = isKnownPlatform(worst.platform) ? PLATFORM_LABEL[worst.platform] : worst.platform;

  const band = el("div", { class: "attention" });
  band.appendChild(svgSpan("attention-icon", ICON_ALERT));

  const text = el("div", { class: "attention-text" });
  text.appendChild(
    el("div", { class: "attention-title" }, `${accountLabel(worst)} · ${platform} ${health.headline}`),
  );
  const extra = warned.length - 1;
  const copy = extra > 0
    ? `${health.consequence} ${extra} other account${extra === 1 ? "" : "s"} also needs attention.`
    : health.consequence;
  text.appendChild(el("div", { class: "attention-copy" }, copy));
  band.appendChild(text);

  const url = reauthUrlFor(worst);
  if (url) {
    const btn = el("button", { class: "btn-raised", type: "button" }, "Reconnect") as HTMLButtonElement;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const before = btn.textContent || "Reconnect";
      btn.textContent = "Opening…";
      const outcome = await handOffAuthUrl(url);
      btn.textContent =
        outcome === "opened" ? "Awaiting auth…" : outcome === "copied" ? "Link copied" : "Can't open here";
      window.setTimeout(() => {
        btn.disabled = false;
        btn.textContent = before;
      }, 4000);
    });
    band.appendChild(btn);
  }

  host.appendChild(band);
}

function renderGroups(known: SocialAccount[]) {
  const host = $("groups");
  host.innerHTML = "";

  // Group by platform, in the canonical platform order so the panel doesn't
  // reshuffle between renders when an account is added or dropped.
  for (const platform of PLATFORMS) {
    const inGroup = known.filter((a) => a.platform === platform);
    if (inGroup.length === 0) continue;

    const head = el("div", { class: "group" });
    head.appendChild(el("span", { class: "group-name" }, PLATFORM_LABEL[platform]));
    head.appendChild(el("span", { class: "group-spacer" }));
    head.appendChild(
      el("span", { class: "group-count" }, `${inGroup.length} account${inGroup.length === 1 ? "" : "s"}`),
    );
    host.appendChild(head);

    for (const account of inGroup) host.appendChild(renderRow(account));
  }
}

function renderChips(known: SocialAccount[]) {
  const chips = $("connect-chips");
  chips.innerHTML = "";

  // Platforms with no account yet come first — for an empty workspace that
  // ordering is the whole grid, and for a populated one it puts the genuinely
  // new options where the eye lands.
  const connected = new Set(known.map((a) => a.platform));
  const order = [...PLATFORMS].sort((a, b) => Number(connected.has(a)) - Number(connected.has(b)));

  for (const platform of order) {
    const url = urls[platform];
    const chip = el("button", { class: "chip", type: "button" }) as HTMLButtonElement;
    chip.appendChild(svgSpan("", PLATFORM_SVG[platform]).firstChild as Node);
    chip.appendChild(el("span", {}, PLATFORM_LABEL[platform]));

    if (!url) {
      chip.dataset.disabled = "true";
      chip.disabled = true;
      chip.title = "Connection URL unavailable.";
      chips.appendChild(chip);
      continue;
    }

    const launch = async () => {
      const label = PLATFORM_LABEL[platform];
      chip.disabled = true;
      const outcome = await handOffAuthUrl(url);
      const span = chip.querySelector("span");
      if (span) {
        span.textContent =
          outcome === "opened" ? "Opened" : outcome === "copied" ? "Copied" : "Can't open";
      }
      window.setTimeout(() => {
        chip.disabled = false;
        if (span) span.textContent = label;
      }, 3000);
    };

    chip.addEventListener("click", () => {
      if (platform === "instagram" && instagramCheckNeeded(connected.has("instagram"))) {
        showInstagramCheck(launch);
        return;
      }
      void launch();
    });
    chips.appendChild(chip);
  }
}

// ── Instagram account-type check ─────────────────────────────────────
//
//
// No `social_connect_prereq_answered` event from here: the iframe's CSP
// blocks every network path except tools/call, which carries error reports
// only.

const IG_CHECK_KEY = "antwork:instagram-professional-confirmed";

function instagramCheckNeeded(hasInstagramAccount: boolean): boolean {
  if (hasInstagramAccount) return false;
  try {
    return window.localStorage.getItem(IG_CHECK_KEY) !== "1";
  } catch {
    // error-reporting: log-only — storage is often blocked in a sandboxed
    // iframe; asking again next time is the safe direction.
    return true;
  }
}

function rememberInstagramConfirmed() {
  try {
    window.localStorage.setItem(IG_CHECK_KEY, "1");
  } catch {
    // error-reporting: log-only — see `instagramCheckNeeded`.
  }
}

function showInstagramCheck(onContinue: () => Promise<void>) {
  document.getElementById("ig-check")?.remove();

  const panel = el("div", {
    id: "ig-check",
    class: "ig-check",
    role: "dialog",
    "aria-labelledby": "ig-check-title",
    tabindex: "-1",
  });
  const head = el("div", { class: "ig-check-head" });
  head.appendChild(svgSpan("ig-check-icon", PLATFORM_SVG.instagram));
  head.appendChild(
    el(
      "div",
      { class: "ig-check-text" },
      el("span", { id: "ig-check-title", class: "ig-check-title" }, "Is your Instagram a Professional account?"),
      el(
        "span",
        { class: "ig-check-copy" },
        "Requires a Professional account (Business or Creator). Personal account? Switch for free in the Instagram app: Settings > Account type and tools > Switch to professional account > Creator.",
      ),
    ),
  );
  panel.appendChild(head);

  const actions = el("div", { class: "ig-check-actions" });
  const yes = el("button", { class: "btn-raised", type: "button" }, "Yes, continue to Instagram") as HTMLButtonElement;
  const notYet = el("button", { class: "ig-check-later", type: "button" }, "Not yet") as HTMLButtonElement;
  yes.addEventListener("click", () => {
    rememberInstagramConfirmed();
    panel.remove();
    void onContinue();
  });
  notYet.addEventListener("click", () => panel.remove());
  actions.append(yes, notYet);
  panel.appendChild(actions);

  $("connect-chips").insertAdjacentElement("afterend", panel);
  panel.scrollIntoView({ block: "nearest" });
  panel.focus({ preventScroll: true });
}

function renderAll() {
  // Any open menu is about to be detached with its row; drop the handle and
  // the document listeners so a later click doesn't reach a dead node.
  closeMenu();

  const known = accounts.filter((a) => isKnownPlatform(a.platform));
  const warned = known
    .filter((a) => healthOf(a).warn)
    .sort((a, b) => healthOf(a).rank - healthOf(b).rank);

  $("meta-ws").textContent = workspaceName;
  $("meta-count").textContent =
    known.length === 0
      ? "no accounts"
      : warned.length > 0
        ? `${known.length} connected · ${warned.length} needs action`
        : `${known.length} connected`;

  renderAttention(warned);
  renderGroups(known);
  renderChips(known);

  $("empty").style.display = known.length === 0 ? "flex" : "none";
  $("connect-title").textContent = known.length === 0 ? "Connect an account" : "Connect another";
}

// ── Bridge actions ───────────────────────────────────────────────────

async function refreshAccounts() {
  try {
    const result = await callServerTool<unknown>("list_social_accounts", {});
    ingestPayload(result);
    revealIfReady();
  } catch (err) {
    reportUiError(err, "connections.refresh_accounts");
    // Don't leave the user staring at a perma-spinner if the fetch fails:
    // reveal the wrapper so the Connect section is at least reachable.
    hasAccountsResult = true;
    revealIfReady();
  }
}

async function fetchUrls() {
  try {
    const result = await callServerTool<unknown>("get_connection_urls", {});
    ingestPayload(result);
    revealIfReady();
  } catch (err) {
    reportUiError(err, "connections.get_connection_urls");
  }
}

const POLL_INTERVAL_MS = 5000;
// How long to keep checking once the user is looking at the panel.
const POLL_WINDOW_MS = 2 * 60_000;
// Hard stop for a panel whose tab never comes back into view.
const POLL_GIVE_UP_MS = 15 * 60_000;

// What the poll is waiting to see change: a new account, or a reconnected
// one whose token health flipped.
function accountsSignature(): string {
  return accounts
    .map((a) => `${a.id ?? a.platform}:${a.tokenHealthStatus ?? ""}`)
    .sort()
    .join("|");
}

function startPolling() {
  const now = Date.now();
  pollBaseline = accountsSignature();
  pollDeadline = now + POLL_WINDOW_MS;
  pollGiveUp = now + POLL_GIVE_UP_MS;
  if (pollTimer !== null) return;
  pollTimer = window.setInterval(() => void pollTick(), POLL_INTERVAL_MS);
}

async function pollTick() {
  if (pollTimer === null) return;
  if (Date.now() >= pollGiveUp) return stopPolling();
  // Hidden means the user is still in the OAuth tab. Nothing can have
  // changed that they could see; the visibility listener checks on return.
  if (document.hidden) return;
  if (Date.now() >= pollDeadline) return stopPolling();
  await refreshAccounts();
  if (accountsSignature() !== pollBaseline) stopPolling();
}

function stopPolling() {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

// Coming back from the OAuth tab is the moment the connection most likely
// landed: check straight away, and give the window a fresh start from here.
document.addEventListener("visibilitychange", () => {
  if (document.hidden || pollTimer === null) return;
  pollDeadline = Math.max(pollDeadline, Date.now() + POLL_WINDOW_MS);
  void pollTick();
});

// ── Wire up ──────────────────────────────────────────────────────────

const refreshBtn = $("btn-refresh") as HTMLButtonElement;
refreshBtn.addEventListener("click", async () => {
  refreshBtn.disabled = true;
  refreshBtn.textContent = "checking…";
  await refreshAccounts();
  refreshBtn.disabled = false;
  refreshBtn.textContent = "refresh";
});

// Set by the launching tool result. Until then the panel holds its loading
// state rather than fetching what that result may already carry.
let sawToolResult = false;

onToolResult((raw) => {
  sawToolResult = true;
  const { hadAccounts, hadUrls } = ingestPayload(raw);
  revealIfReady();

  // Whichever side of the payload is missing, fetch it once so the UI is
  // complete regardless of which tool launched the panel.
  if (!hadAccounts && !didFetchAccounts) {
    didFetchAccounts = true;
    void refreshAccounts();
  }
  if (!hadUrls && !didFetchUrls) {
    didFetchUrls = true;
    void fetchUrls();
  }
});

$("empty-icon").innerHTML = ICON_UNPLUG;

// Fetch both halves only if the host never delivers the launching result.
//
// This used to fetch both the moment the bridge was ready, to avoid a flash of
// "no accounts connected". But the panel opens as the RESULT of
// `list_social_accounts` (or `get_connection_urls`), so that eager call
// re-asked the question the result was about to answer: every model call of
// `list_social_accounts` cost two. The loading state already covers the gap —
// nothing renders until accounts land — and onToolResult above fetches
// whichever half the result lacks.
const LAUNCH_RESULT_GRACE_MS = 3000;

void connect({ appInfo: { name: "Antwork Social Connections", version: "2.0.0" }, appSlug: "connections-panel" })
  .then(() => {
    window.setTimeout(() => {
      if (sawToolResult) return;
      if (!didFetchAccounts) {
        didFetchAccounts = true;
        void refreshAccounts();
      }
      if (!didFetchUrls) {
        didFetchUrls = true;
        void fetchUrls();
      }
    }, LAUNCH_RESULT_GRACE_MS);
  })
  .catch((err) => {
    reportUiError(err, "connections.connect");
  });
