// Workspace-header strip rendered at the top of every Antwork MCP App
// iframe so users always see which workspace the surface is scoped to.
//
// Resolution order for which workspace to show:
//   1. An explicit `workspaceId` set by the host app (the iframe knows
//      because the tool result carried one — e.g. get_post → workspace
//      of that post). Apps call `controller.setWorkspaceId(id)` once
//      they extract it.
//   2. The user's persisted default workspace (`defaultWorkspaceId`
//      surfaced by list_workspaces).
//   3. The user's only workspace, if singular.
//   4. A muted "Multiple workspaces" placeholder otherwise.
//
// The header pulls workspace metadata once via list_workspaces and caches
// the result module-locally so 7 different iframes mounting the header
// across one chat don't each re-fetch.

import "./workspace-header.css";
import { callServerTool, observeToolResult, reportUiError } from "./ui-bridge";

interface WorkspaceListEntry {
  id: string;
  name: string;
  logoUrl?: string;
  /** data: URL produced server-side by to_inline_data_url. */
  logoData?: string;
  isDefault?: boolean;
}

interface WorkspaceListResult {
  workspaces?: WorkspaceListEntry[];
  defaultWorkspaceId?: string | null;
}

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

export interface WorkspaceHeaderOptions {
  /**
   * Fires when the user picks (or switches) a workspace via the header
   * picker. Apps wire their refetch logic here so the surface they
   * render reloads against the newly-committed workspace.
   */
  onWorkspaceChange?: (id: string) => void;
  /**
   * Render the header as a static label only — no Switch/Choose button,
   * no dropdown. Used by surfaces that show a single specific record
   * (e.g. a post the user just created), where switching workspace
   * mid-view doesn't make sense.
   */
  locked?: boolean;
}

export interface WorkspaceHeaderController {
  /** Tell the header which workspace this iframe is showing. */
  setWorkspaceId(id: string | null | undefined): void;
  /** Force a re-fetch of the workspace list. */
  refresh(): Promise<void>;
  /** Return the resolved workspace info (may be null until first fetch). */
  current(): WorkspaceListEntry | null;
}

let _workspacesPromise: Promise<WorkspaceListResult> | null = null;
/** Set once a list_workspaces response (which carries logoData) has landed. */
let _seededWithLogos = false;
/** Lets a mounted header repaint when a seed arrives after first render. */
let _pendingSeed: (() => void) | null = null;

function readToolResult(raw: unknown): Record<string, unknown> {
  const params = (raw ?? {}) as ToolResultParams;
  if (params.structuredContent && typeof params.structuredContent === "object") {
    return params.structuredContent as Record<string, unknown>;
  }
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      // error-reporting: log-only — probes a text block that may not be JSON.
      // A parse failure is the normal negative case here, not a defect.
    }
  }
  return {};
}

// Every workspace-scoped tool result carries `workspaceHeader` — the list and
// default id this header needs — so the common path never calls
// list_workspaces. The module-local promise cache below cannot span iframe
// boundaries (each app is its own document), which is why N iframes in a chat
// used to mean N identical fetches. Seeding from the result removes the fetch
// entirely rather than trying to cache it better.
//
// Logos are absent from that payload on purpose (30-80KB each, and it rides on
// every result the model reads), so a seeded entry renders initials. A real
// list_workspaces later — or an explicit refresh() — fills logos in.
observeToolResult((params) => {
  try {
    const obj = readToolResult(params as ToolResultParams);
    const header = obj["workspaceHeader"] as WorkspaceListResult | undefined;
    if (!header || !Array.isArray(header.workspaces)) return;
    // Don't clobber a richer list that already carries logoData.
    if (_seededWithLogos) return;
    _workspacesPromise = Promise.resolve(header);
    _pendingSeed?.();
  } catch {
    // error-reporting: log-only — a malformed result must never break the
    // header; it falls back to fetching the workspace list itself.
  }
});

async function fetchWorkspaces(force = false): Promise<WorkspaceListResult> {
  if (!force && _workspacesPromise) return _workspacesPromise;
  _workspacesPromise = (async () => {
    try {
      const raw = await callServerTool<unknown>("list_workspaces", {});
      const obj = readToolResult(raw);
      _seededWithLogos = true;
      return obj as WorkspaceListResult;
    } catch (err) {
      reportUiError(err, "workspace_header.list_workspaces");
      return {};
    }
  })();
  return _workspacesPromise;
}

function pickWorkspace(
  list: WorkspaceListEntry[],
  defaultId: string | null | undefined,
  preferredId: string | null | undefined,
): WorkspaceListEntry | null {
  if (preferredId) {
    const m = list.find((w) => w.id === preferredId);
    if (m) return m;
  }
  if (defaultId) {
    const m = list.find((w) => w.id === defaultId);
    if (m) return m;
  }
  if (list.length === 1) return list[0];
  return null;
}

function initials(name: string): string {
  if (!name) return "?";
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * Mount the workspace header at the top of the iframe. By default the
 * header is prepended to `<body>` so any app gets it with a single import
 * + call. Pass an explicit `host` to control placement.
 *
 * Returns a controller the caller uses to push the iframe-specific
 * workspace ID once it's extracted from a tool result.
 */
export function mountWorkspaceHeader(
  hostOrOpts?: HTMLElement | WorkspaceHeaderOptions,
  maybeOpts?: WorkspaceHeaderOptions,
): WorkspaceHeaderController {
  const host = hostOrOpts instanceof HTMLElement ? hostOrOpts : undefined;
  const opts: WorkspaceHeaderOptions =
    (host ? maybeOpts : (hostOrOpts as WorkspaceHeaderOptions | undefined)) || {};

  const root = document.createElement("div");
  root.className = "antwork-ws-header loading";

  const target = host ?? document.body;
  if (host) {
    host.innerHTML = "";
    host.appendChild(root);
  } else {
    target.insertBefore(root, target.firstChild);
  }

  const logoBox = document.createElement("div");
  logoBox.className = "antwork-ws-header-logo";

  const text = document.createElement("div");
  text.className = "antwork-ws-header-text";

  const eyebrow = document.createElement("div");
  eyebrow.className = "antwork-ws-header-eyebrow";
  eyebrow.textContent = "Workspace";

  const nameEl = document.createElement("div");
  nameEl.className = "antwork-ws-header-name muted";
  nameEl.textContent = "loading…";

  text.appendChild(eyebrow);
  text.appendChild(nameEl);
  root.appendChild(logoBox);
  root.appendChild(text);

  let preferredId: string | null = null;
  let resolved: WorkspaceListEntry | null = null;
  let listCache: WorkspaceListEntry[] = [];
  let defaultIdCache: string | null = null;
  let pickBusy = false;
  let menuOpen = false;

  // Position the dropdown relative to the header. We anchor it to the
  // header root so it works regardless of where the iframe places it.
  root.style.position = "relative";

  const menu = document.createElement("div");
  menu.className = "antwork-ws-menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  root.appendChild(menu);

  function clearAuxNodes() {
    // Drop any "Switch" / chevron / picker button left over from a prior
    // paint so we don't accumulate duplicates across re-renders. The
    // dropdown panel itself is reused.
    Array.from(
      root.querySelectorAll(
        ".antwork-ws-header-switch, .antwork-ws-header-pickbtn",
      ),
    ).forEach((n) => n.remove());
  }

  function setLogo(ws: WorkspaceListEntry | null) {
    logoBox.innerHTML = "";
    if (ws?.logoData) {
      const img = document.createElement("img");
      img.src = ws.logoData;
      img.alt = "";
      logoBox.appendChild(img);
    } else if (ws?.name) {
      logoBox.textContent = initials(ws.name);
    } else {
      logoBox.textContent = "·";
    }
  }

  function renderMenu() {
    menu.innerHTML = "";
    if (listCache.length === 0) {
      const empty = document.createElement("div");
      empty.className = "antwork-ws-menu-empty";
      empty.textContent = "No workspaces available.";
      menu.appendChild(empty);
      return;
    }
    for (const ws of listCache) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "antwork-ws-menu-item";
      item.setAttribute("role", "option");
      const isCurrent = resolved?.id === ws.id;
      if (isCurrent) {
        item.classList.add("current");
        item.setAttribute("aria-selected", "true");
      }

      const itemLogo = document.createElement("span");
      itemLogo.className = "antwork-ws-menu-logo";
      if (ws.logoData) {
        const img = document.createElement("img");
        img.src = ws.logoData;
        img.alt = "";
        itemLogo.appendChild(img);
      } else {
        itemLogo.textContent = initials(ws.name);
      }
      item.appendChild(itemLogo);

      const itemName = document.createElement("span");
      itemName.className = "antwork-ws-menu-name";
      itemName.textContent = ws.name || "(unnamed)";
      item.appendChild(itemName);

      if (defaultIdCache === ws.id) {
        const badge = document.createElement("span");
        badge.className = "antwork-ws-menu-badge";
        badge.textContent = "default";
        item.appendChild(badge);
      }

      item.addEventListener("click", () => void chooseWorkspace(ws.id));
      menu.appendChild(item);
    }
  }

  function openMenu() {
    if (menuOpen) return;
    if (listCache.length <= 1) return;
    renderMenu();
    menuOpen = true;
    menu.hidden = false;
    root.classList.add("menu-open");
    requestAnimationFrame(() => {
      document.addEventListener("mousedown", onDocClick, true);
      document.addEventListener("keydown", onDocKey, true);
    });
  }

  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    menu.hidden = true;
    root.classList.remove("menu-open");
    document.removeEventListener("mousedown", onDocClick, true);
    document.removeEventListener("keydown", onDocKey, true);
  }

  function toggleMenu() {
    if (menuOpen) closeMenu();
    else openMenu();
  }

  function onDocClick(e: MouseEvent) {
    if (!(e.target instanceof Node)) return;
    if (root.contains(e.target)) return;
    closeMenu();
  }

  function onDocKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeMenu();
    }
  }

  function paintResolved(ws: WorkspaceListEntry) {
    root.classList.remove("loading");
    root.classList.remove("picker");
    nameEl.classList.remove("muted");
    eyebrow.textContent = "Workspace";
    nameEl.textContent = ws.name || "(unnamed workspace)";
    setLogo(ws);
    clearAuxNodes();

    // Switch affordance — clicking it opens the dropdown so the user can
    // pick a different workspace without going to chat.
    if (!opts.locked && listCache.length > 1) {
      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "antwork-ws-header-switch";
      switchBtn.setAttribute("aria-haspopup", "listbox");
      switchBtn.setAttribute("aria-expanded", String(menuOpen));
      switchBtn.innerHTML =
        'Switch <span aria-hidden="true" class="antwork-ws-header-caret">▾</span>';
      switchBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleMenu();
        switchBtn.setAttribute("aria-expanded", String(menuOpen));
      });
      root.appendChild(switchBtn);
    }
  }

  function paintPicker() {
    root.classList.remove("loading");
    root.classList.add("picker");
    nameEl.classList.add("muted");
    setLogo(null);
    clearAuxNodes();

    if (listCache.length === 0) {
      eyebrow.textContent = "Workspace";
      nameEl.textContent = "No workspace available";
      return;
    }

    eyebrow.textContent = "Pick workspace";
    nameEl.textContent =
      listCache.length === 1 ? listCache[0].name : "to scope this view";

    if (opts.locked) return;

    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "antwork-ws-header-pickbtn";
    pickBtn.setAttribute("aria-haspopup", "listbox");
    pickBtn.setAttribute("aria-expanded", String(menuOpen));
    pickBtn.innerHTML =
      'Choose <span aria-hidden="true" class="antwork-ws-header-caret">▾</span>';
    pickBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMenu();
      pickBtn.setAttribute("aria-expanded", String(menuOpen));
    });
    root.appendChild(pickBtn);
  }

  function paint() {
    closeMenu();
    if (resolved) {
      paintResolved(resolved);
    } else {
      paintPicker();
    }
    if (menuOpen) renderMenu();
  }

  function recompute() {
    resolved = pickWorkspace(listCache, defaultIdCache, preferredId);
    paint();
  }

  async function chooseWorkspace(id: string) {
    if (pickBusy) return;
    pickBusy = true;
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>(".antwork-ws-menu-item"),
    );
    items.forEach((b) => {
      b.disabled = true;
      const name = listCache.find((w) => w.id === id)?.name || "";
      const itemName = b.querySelector(".antwork-ws-menu-name")?.textContent || "";
      if (itemName === name) b.classList.add("loading");
    });

    // Optimistic local update: flip preferred + default immediately so
    // the header repaints to the new workspace, the dropdown closes, and
    // the consumer's data refetch can start in parallel. We trust the
    // existing `listCache` for name/logo — workspace metadata rarely
    // changes, and re-fetching `list_workspaces` here was the single
    // largest contributor to switch latency (one full roundtrip + a
    // server-side thread pool inlining every workspace logo).
    preferredId = id;
    defaultIdCache = id;
    recompute();

    // Kick off both side effects in parallel — the persisted default
    // and the consumer refetch are independent. The UI only needs the
    // refetch to complete to show data; the persist is fire-and-forget
    // from the user's perspective.
    const persistP = callServerTool<unknown>("set_default_workspace", {
      workspace_id: id,
    }).catch((err) => {
      // The header already switched optimistically, so a failure here leaves the
      // UI showing one workspace while every later tool call resolves another.
      reportUiError(err, "workspace_header.set_default_workspace");
    });

    try {
      opts.onWorkspaceChange?.(id);
    } finally {
      // Don't await the persist before re-enabling the picker — the user
      // can keep clicking. We still let it finish in the background.
      void persistP.finally(() => { pickBusy = false; });
    }
  }

  async function load(force = false) {
    const data = await fetchWorkspaces(force);
    listCache = Array.isArray(data.workspaces) ? data.workspaces : [];
    defaultIdCache = typeof data.defaultWorkspaceId === "string" ? data.defaultWorkspaceId : null;
    recompute();
  }

  void load();

  // A header can mount before the seeding tool result arrives (the host pushes
  // the result after the iframe boots). Repaint when it lands, so the first
  // paint isn't stuck on the empty-state placeholder.
  _pendingSeed = () => { void load(); };

  return {
    setWorkspaceId(id) {
      const next = id || null;
      if (next === preferredId) return;
      preferredId = next;
      recompute();
    },
    async refresh() {
      await load(true);
    },
    current() {
      return resolved;
    },
  };
}
