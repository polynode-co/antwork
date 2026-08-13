// Antwork connections-panel MCP App. Renders a "Connected" section listing
// every active social account (multiple accounts per platform supported) and
// an "Add account" section with one Connect button per platform.
//
// Wired to two tools:
//   - get_connection_urls    → primary launch payload (urls + connected lists)
//   - list_social_accounts   → fallback / refresh status
//
// After the user clicks Connect, the panel polls list_social_accounts via the
// bridge so the badges flip without a manual reload.

import "../../_shared/design-tokens.css";
import { connect, onToolResult, callServerTool, openLink, getHostCapabilities, reportUiError } from "../../_shared/ui-bridge";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";

const wsHeader = mountWorkspaceHeader({
  onWorkspaceChange: async (id) => {
    try {
      const [urls, accts] = await Promise.all([
        callServerTool<unknown>("get_connection_urls", { workspace_id: id }),
        callServerTool<unknown>("list_social_accounts", { workspace_id: id }),
      ]);
      ingestPayload(urls);
      ingestPayload(accts);
      renderAll();
    } catch (err) {
      reportUiError(err, "connections.workspace_switch_refetch");
    }
  },
});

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
  tokenHealthStatus?: string; // "healthy" | "needs_reauth" | …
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

let urls: Record<string, string> = {};
let accounts: SocialAccount[] = [];
let pollTimer: number | null = null;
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

function platformIcon(platform: Platform, small = false): HTMLElement {
  const wrap = el("div", { class: `icon icon-${platform}${small ? " icon-sm" : ""}` });
  wrap.innerHTML = PLATFORM_SVG[platform];
  return wrap;
}

function isKnownPlatform(p: string): p is Platform {
  return (PLATFORMS as readonly string[]).includes(p);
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

  // Pin the workspace header to the workspace whose connections we're showing.
  const wid = (sc as { workspaceId?: string }).workspaceId;
  if (wid) wsHeader.setWorkspaceId(wid);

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

// ── Rendering ────────────────────────────────────────────────────────

function statusBadge(account: SocialAccount): HTMLElement {
  const isWarn = !!account.tokenHealthStatus && account.tokenHealthStatus !== "healthy";
  const badge = el("span", { class: "badge " + (isWarn ? "warn" : "connected") });
  badge.appendChild(el("span", { class: "dot" }));
  badge.appendChild(document.createTextNode(isWarn ? "WARN" : "LIVE"));
  return badge;
}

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
    const img = el("img", { src, alt: account.accountName || account.platform, referrerpolicy: "no-referrer" }) as HTMLImageElement;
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
    const badge = el("div", { class: `avatar-badge icon icon-${account.platform}` });
    badge.innerHTML = PLATFORM_SVG[account.platform];
    wrap.appendChild(badge);
  }
  return wrap;
}

// Lucide-style outline glyphs (stroke = currentColor); keeps the action
// affordances visually consistent across both buttons.
const ICON_REFRESH =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M20.49 15a9 9 0 0 1-14.85 3.36L1 14"/></svg>';
const ICON_TRASH =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';

function iconButton(opts: {
  variant?: "default" | "warn" | "danger";
  title: string;
  svg: string;
  onClick: (btn: HTMLButtonElement) => void | Promise<void>;
  disabled?: boolean;
}): HTMLButtonElement {
  const cls = "icon-btn" + (opts.variant === "warn" ? " warn" : opts.variant === "danger" ? " danger" : "");
  const btn = el("button", { class: cls, title: opts.title, "aria-label": opts.title }) as HTMLButtonElement;
  btn.innerHTML = opts.svg;
  if (opts.disabled) btn.disabled = true;
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    await opts.onClick(btn);
  });
  return btn;
}

async function openAuthUrl(url: string, btn: HTMLButtonElement, busyLabel: string) {
  const restore = () => {
    btn.disabled = false;
    btn.innerHTML = ICON_REFRESH;
    btn.title = busyLabel;
  };
  if ("openLinks" in getHostCapabilities()) {
    btn.disabled = true;
    btn.title = "Opening…";
    try {
      await openLink(url);
      startPolling();
      btn.title = "Awaiting auth…";
    } catch (err) {
      // error-reporting: log-only — the host declined to open the OAuth link;
      // the clipboard fallback below is the documented path for that.
      console.warn("[antwork connections] ui/open-link failed:", err);
      try {
        await navigator.clipboard.writeText(url);
        btn.title = "Link copied — paste in browser";
      } catch {
        // error-reporting: log-only — clipboard is permission-gated.
      }
    } finally {
      setTimeout(restore, 4000);
    }
  } else {
    try {
      await navigator.clipboard.writeText(url);
      btn.title = "Link copied — paste in browser";
      setTimeout(restore, 4000);
    } catch {
      // error-reporting: log-only — neither openLink nor clipboard is
      // available; the button says so.
      btn.disabled = true;
      btn.title = "Cannot open in this client";
    }
  }
}

// Track the in-flight "armed" disconnect button so a fresh re-render doesn't
// leave orphaned timers, and so only one disconnect can be armed at a time.
let armedDisconnect: { btn: HTMLButtonElement; timer: number; accountId: string } | null = null;

function disarmDisconnect() {
  if (!armedDisconnect) return;
  const { btn, timer } = armedDisconnect;
  window.clearTimeout(timer);
  btn.classList.remove("armed");
  btn.innerHTML = ICON_TRASH;
  btn.title = "Disconnect";
  armedDisconnect = null;
}

async function disconnectAccount(account: SocialAccount, btn: HTMLButtonElement) {
  if (!account.id) return;

  // First click arms; second click within ~4 s confirms. window.confirm() is
  // blocked by the MCP iframe sandbox so the affordance has to be inline.
  if (!armedDisconnect || armedDisconnect.btn !== btn) {
    if (armedDisconnect) disarmDisconnect();
    btn.classList.add("armed");
    btn.innerHTML = "Sure?";
    btn.title = "Click again to disconnect";
    const timer = window.setTimeout(() => {
      if (armedDisconnect?.btn === btn) disarmDisconnect();
    }, 4000);
    armedDisconnect = { btn, timer, accountId: account.id };
    return;
  }

  // Confirmed.
  window.clearTimeout(armedDisconnect.timer);
  armedDisconnect = null;
  btn.disabled = true;
  btn.classList.remove("armed");
  btn.innerHTML = ICON_TRASH;
  btn.title = "Disconnecting…";
  try {
    await callServerTool<unknown>("disconnect_social_account", { account_id: account.id });
    // Optimistically drop the row; the next refresh will reconcile.
    accounts = accounts.filter((a) => a.id !== account.id);
    renderAll();
    void refreshAccounts();
  } catch (err) {
    reportUiError(err, "connections.disconnect_account");
    btn.disabled = false;
    btn.title = "Disconnect";
  }
}

function renderConnectedRow(account: SocialAccount): HTMLElement | null {
  if (!isKnownPlatform(account.platform)) return null;
  const isWarn = !!account.tokenHealthStatus && account.tokenHealthStatus !== "healthy";
  const row = el("div", { class: "row" + (isWarn ? " warn" : "") });
  row.appendChild(avatarTile(account));

  const info = el("div", { class: "info" });
  const handle = account.accountHandle || account.accountName || "";
  const name = handle
    ? `${handle} · ${PLATFORM_LABEL[account.platform]}`
    : PLATFORM_LABEL[account.platform];
  info.appendChild(el("div", { class: "name" }, name));

  let sub: string;
  if (isWarn) {
    sub = "Token expired · re-auth needed";
  } else if (account.accountName && account.accountName !== handle) {
    sub = account.accountName;
  } else {
    sub = "Connected";
  }
  info.appendChild(el("div", { class: "sub" + (isWarn ? " warn" : "") }, sub));
  row.appendChild(info);

  row.appendChild(statusBadge(account));

  const actions = el("div", { class: "row-actions" });

  // Re-auth: account-specific URL when available; falls back to the generic
  // platform connect URL (which produces a fresh account but at least gets
  // the user moving).
  const reauthUrl = account.reauthUrl || urls[account.platform];
  if (reauthUrl) {
    actions.appendChild(
      iconButton({
        variant: isWarn ? "warn" : "default",
        title: isWarn ? "Re-authenticate" : "Refresh token",
        svg: ICON_REFRESH,
        onClick: (btn) => openAuthUrl(reauthUrl, btn, "Re-authenticate"),
      })
    );
  }

  if (account.id) {
    actions.appendChild(
      iconButton({
        variant: "danger",
        title: "Disconnect",
        svg: ICON_TRASH,
        onClick: (btn) => disconnectAccount(account, btn),
      })
    );
  }

  row.appendChild(actions);
  return row;
}

function renderConnectTile(platform: Platform): HTMLElement {
  // All platforms are rendered as same-sized tiles regardless of whether an
  // account is already connected — the user can always add another. No
  // count badges; the connected count lives in the section above.
  const url = urls[platform];
  const tile = el("div", { class: "connect-tile" });
  tile.appendChild(platformIcon(platform));
  tile.appendChild(el("span", {}, PLATFORM_LABEL[platform]));

  if (!url) {
    (tile as HTMLDivElement).style.opacity = "0.45";
    (tile as HTMLDivElement).style.cursor = "not-allowed";
    tile.title = "Connection URL unavailable.";
    return tile;
  }

  tile.addEventListener("click", async () => {
    if ("openLinks" in getHostCapabilities()) {
      try {
        await openLink(url);
        startPolling();
      } catch (err) {
        // error-reporting: log-only — host declined the link; clipboard is the
        // documented fallback.
        console.warn("[antwork connections] ui/open-link failed:", err);
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          // error-reporting: log-only — clipboard is permission-gated.
        }
      }
    } else {
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        // error-reporting: log-only — clipboard is permission-gated.
      }
    }
  });
  return tile;
}

function renderAll() {
  const connectedList = $("connected-list");
  const connectedEmpty = $("connected-empty");
  const addList = $("add-list");

  // Any armed disconnect button will be wiped out by the innerHTML reset; clear
  // the tracking handle so future clicks re-arm cleanly.
  if (armedDisconnect) disarmDisconnect();

  connectedList.innerHTML = "";
  addList.innerHTML = "";

  // Connected section — one row per active account, in payload order.
  let connectedShown = 0;
  for (const account of accounts) {
    const row = renderConnectedRow(account);
    if (row) {
      connectedList.appendChild(row);
      connectedShown++;
    }
  }
  connectedList.style.display = connectedShown > 0 ? "" : "none";
  connectedEmpty.style.display = connectedShown > 0 ? "none" : "block";

  // Connect section — every supported platform is a same-sized tile so the
  // user can pick any one to connect (or add another account on).
  for (const p of PLATFORMS) {
    addList.appendChild(renderConnectTile(p));
  }

  $("count").textContent = connectedShown === 0
    ? "0 connected"
    : connectedShown === 1
      ? "1 connected"
      : `${connectedShown} connected`;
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

// Kick off both fetches as soon as the bridge is ready instead of waiting for
// the host to push the launching tool's result. The host's onToolResult is
// usually fast but can arrive a beat after mount — and the launching tool
// often only carries platform names (get_connection_urls) or nothing useful
// (disconnect_social_account result). Eager-fetching list_social_accounts
// means the iframe stays on the loading state for a fraction of a second
// instead of flashing "no accounts connected" before the real data lands.
void connect({ appInfo: { name: "Antwork Social Connections", version: "1.1.0" }, appSlug: "connections-panel" })
  .then(() => {
    if (!didFetchAccounts) {
      didFetchAccounts = true;
      void refreshAccounts();
    }
    if (!didFetchUrls) {
      didFetchUrls = true;
      void fetchUrls();
    }
  })
  .catch((err) => {
    reportUiError(err, "connections.connect");
  });
