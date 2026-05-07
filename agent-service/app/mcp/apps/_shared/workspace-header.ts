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

  function clearAuxNodes() {
    // Drop any picker pills / "Switch" button left over from a prior paint
    // so we don't accumulate duplicates across re-renders.
    Array.from(root.querySelectorAll(".antwork-ws-header-pills, .antwork-ws-header-switch")).forEach(
      (n) => n.remove(),
    );
  }

  function paintResolved(ws: WorkspaceListEntry) {
    root.classList.remove("loading");
    root.classList.remove("picker");
    nameEl.classList.remove("muted");
    eyebrow.textContent = "Workspace";
    nameEl.textContent = ws.name || "(unnamed workspace)";
    logoBox.innerHTML = "";
    if (ws.logoData) {
      const img = document.createElement("img");
      img.src = ws.logoData;
      img.alt = "";
      logoBox.appendChild(img);
    } else {
      logoBox.textContent = initials(ws.name);
    }
    clearAuxNodes();

    // Switch affordance — clicking it returns the header to picker mode
    // so the user can pick a different workspace without going to chat.
    if (listCache.length > 1) {
      const switchBtn = document.createElement("button");
      switchBtn.type = "button";
      switchBtn.className = "antwork-ws-header-switch";
      switchBtn.textContent = "Switch";
      switchBtn.addEventListener("click", () => {
        // Drop the local override so the picker re-shows; persisted
        // default is left alone — only `chooseWorkspace` mutates it.
        preferredId = null;
        resolved = null;
        paint();
      });
      root.appendChild(switchBtn);
    }
  }

  function paintPicker() {
    root.classList.remove("loading");
    root.classList.add("picker");
    nameEl.classList.add("muted");
    logoBox.innerHTML = "";
    logoBox.textContent = "·";
    clearAuxNodes();

    if (listCache.length === 0) {
      eyebrow.textContent = "Workspace";
      nameEl.textContent = "No workspace available";
      return;
    }

    eyebrow.textContent = "Pick workspace";
    nameEl.textContent = listCache.length === 1 ? "" : "to scope this view";

    const pills = document.createElement("div");
    pills.className = "antwork-ws-header-pills";
    for (const ws of listCache) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "antwork-ws-pill";
      pill.textContent = ws.name || "(unnamed)";
      pill.addEventListener("click", () => void chooseWorkspace(ws.id));
      pills.appendChild(pill);
    }
    root.appendChild(pills);
  }

  function paint() {
    if (resolved) {
      paintResolved(resolved);
    } else {
      paintPicker();
    }
  }

  function recompute() {
    resolved = pickWorkspace(listCache, defaultIdCache, preferredId);
    paint();
  }

  async function chooseWorkspace(id: string) {
    if (pickBusy) return;
    pickBusy = true;
    const pillButtons = Array.from(
      root.querySelectorAll<HTMLButtonElement>(".antwork-ws-pill"),
    );
    pillButtons.forEach((b) => {
      b.disabled = true;
      b.classList.toggle(
        "selected",
        b.textContent === (listCache.find((w) => w.id === id)?.name || ""),
      );
    });
    try {
      // Persist on the user account so every other tool call inherits
      // this choice. The header would still work without persistence —
      // we'd flip locally — but the whole point of the recent
      // `defaultWorkspaceId` plumbing is to make this stick across tools.
      await callServerTool<unknown>("set_default_workspace", { workspace_id: id });
      defaultIdCache = id;
      preferredId = id;
      // Re-fetch in case the response also brought back fresh names/logos.
      await load(true);
      opts.onWorkspaceChange?.(id);
    } catch (err) {
      console.warn("[workspace-header] set_default_workspace failed:", err);
      // Local-only fallback — the consumer's onWorkspaceChange still
      // fires so the surface can refetch against this workspace, even if
      // we couldn't persist the preference.
      preferredId = id;
      recompute();
      opts.onWorkspaceChange?.(id);
    } finally {
      pickBusy = false;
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
