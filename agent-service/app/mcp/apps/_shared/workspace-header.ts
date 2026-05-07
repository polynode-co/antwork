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
import { callServerTool } from "./ui-bridge";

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
    } catch { /* not JSON */ }
  }
  return {};
}

async function fetchWorkspaces(force = false): Promise<WorkspaceListResult> {
  if (!force && _workspacesPromise) return _workspacesPromise;
  _workspacesPromise = (async () => {
    try {
      const raw = await callServerTool<unknown>("list_workspaces", {});
      const obj = readToolResult(raw);
      return obj as WorkspaceListResult;
    } catch (err) {
      console.warn("[workspace-header] list_workspaces failed:", err);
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
      console.warn("[workspace-header] set_default_workspace failed:", err);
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
