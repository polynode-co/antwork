// Antwork upload-zone MCP App.
//
// Renders an in-chat drop-zone iframe that surfaces when start_media_upload
// is called. The user picks/drops a file, we POST it as multipart/form-data
// directly to the one-shot uploadUrl that the server mints. Going through
// the HTTP endpoint (rather than the MCP RPC channel) avoids the silent
// stalls we used to see with base64 encoded payloads in tool args.
//
// start_media_upload's structuredContent carries the target workspaceId and
// uploadUrl when only one workspace exists; for multi-workspace users it
// returns a `workspaces` picker and the iframe mints a fresh token via
// get_media_upload_url once the user picks one.

import "../../_shared/design-tokens.css";
import { callServerTool, connect, onToolResult } from "../../_shared/ui-bridge";
import { mountWorkspaceHeader } from "../../_shared/workspace-header";

const wsHeader = mountWorkspaceHeader();

interface ToolResultParams {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
}

interface WorkspaceOption {
  id: string;
  name: string;
}

interface UploadZoneContext {
  workspaceId?: string;
  uploadUrl?: string;
  expiresAt?: number;
  workspaces?: WorkspaceOption[];
  panelId?: string;
  isDuplicate?: boolean;
}

// Server-side ceilings are 25 MB (images / PDFs) and 100 MB (videos). We
// cap at 100 here as a client-side fail-fast — the server still re-checks
// per-kind and will reject with a 413 if needed.
const MAX_FILE_BYTES = 100 * 1024 * 1024;

// When the model calls start_media_upload twice in the same turn, the server
// returns the same panelId on the second call. We claim the panelId in
// sessionStorage on mount — if another instance already claimed it, this is
// the duplicate render and we collapse to a compact "already open above"
// stub instead of a second drop-zone.
const PANEL_CLAIM_PREFIX = "antwork-upload-panel:";
const PANEL_CLAIM_TTL_MS = 10 * 60 * 1000;
const INSTANCE_ID = (() => {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  return `i-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
})();

interface PanelClaim {
  instanceId: string;
  claimedAt: number;
}

function readPanelClaim(panelId: string): PanelClaim | null {
  try {
    const raw = sessionStorage.getItem(PANEL_CLAIM_PREFIX + panelId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PanelClaim>;
    if (typeof parsed.instanceId !== "string" || typeof parsed.claimedAt !== "number") return null;
    if (Date.now() - parsed.claimedAt > PANEL_CLAIM_TTL_MS) return null;
    return { instanceId: parsed.instanceId, claimedAt: parsed.claimedAt };
  } catch {
    return null;
  }
}

function writePanelClaim(panelId: string): void {
  try {
    const claim: PanelClaim = { instanceId: INSTANCE_ID, claimedAt: Date.now() };
    sessionStorage.setItem(PANEL_CLAIM_PREFIX + panelId, JSON.stringify(claim));
  } catch { /* sessionStorage may be unavailable; worst case is a visual dup */ }
}

let ctx: UploadZoneContext = {};
let busy = false;
let collapsedAsDuplicate = false;

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`element #${id} missing`);
  return el;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function showStatus(kind: "muted" | "success" | "error", text: string) {
  const status = $("status");
  status.className = `status ${kind}`;
  status.textContent = text;
  status.style.display = "";
}

function hideStatus() {
  const status = $("status");
  status.style.display = "none";
}

// Per-file row handle returned by `buildUploadRow`. The driver mutates
// `bar.style.width`, `status.textContent`, and `row.className` as the
// file moves through queued → reading → uploading → done / failed. Direct
// DOM refs (rather than re-querying by id) since rows are batch-created.
interface UploadRow {
  row: HTMLElement;
  bar: HTMLElement;
  status: HTMLElement;
}

function buildUploadRow(file: File): UploadRow {
  const row = document.createElement("div");
  row.className = "upload-row queued";

  const name = document.createElement("div");
  name.className = "upload-row-name";
  name.textContent = file.name;
  row.appendChild(name);

  const size = document.createElement("div");
  size.className = "upload-row-size";
  size.textContent = formatSize(file.size);
  row.appendChild(size);

  const bar = document.createElement("div");
  bar.className = "upload-row-progress";
  const fill = document.createElement("span");
  bar.appendChild(fill);
  row.appendChild(bar);

  const status = document.createElement("div");
  status.className = "upload-row-status";
  status.textContent = "Queued";
  row.appendChild(status);

  return { row, bar: fill, status };
}

type RowPhase = "queued" | "reading" | "uploading" | "done" | "failed";

function setRowPhase(handle: UploadRow, phase: RowPhase, label: string) {
  handle.row.className = `upload-row ${phase}`;
  handle.status.textContent = label;
}

function setRowProgress(handle: UploadRow, pct: number) {
  handle.bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

function clearUploadList() {
  const list = $("upload-list");
  list.innerHTML = "";
  list.style.display = "none";
}

function setBusy(on: boolean) {
  busy = on;
  $("dropzone").classList.toggle("busy", on);
}

// Make sure `ctx.uploadUrl` is populated for the current workspace. The URL
// is normally minted server-side by start_media_upload, but a few paths land
// us with `ctx.workspaceId` set (the fallback list_workspaces → defaultId,
// or a single-workspace auto-pick) and no URL — mint here so the upload
// doesn't fail mid-flow.
async function ensureUploadUrl(): Promise<void> {
  if (ctx.uploadUrl || !ctx.workspaceId) return;
  try {
    const res = await callServerTool<unknown>("get_media_upload_url", {
      workspace_id: ctx.workspaceId,
    });
    const obj = readResultPayload(res);
    if (typeof obj.uploadUrl === "string") {
      ctx.uploadUrl = obj.uploadUrl;
      ($("fallback-link") as HTMLElement).style.display = "";
      ($("fallback-anchor") as HTMLAnchorElement).href = obj.uploadUrl;
    } else if (typeof obj.error === "string") {
      console.error("[upload-zone] get_media_upload_url returned error:", obj.error);
    }
  } catch (err) {
    console.error("[upload-zone] get_media_upload_url failed:", err);
  }
}

// Upload one file end-to-end, mutating its row's progress bar + status
// as it moves through phases. Throws on failure so the batch driver can
// collect errors across files. On failure, the row stays visible with
// red styling and the error message in the status slot, so the user can
// see exactly which file went wrong without scanning a separate banner.
async function uploadOne(file: File, handle: UploadRow): Promise<void> {
  if (!file.size) throw new Error("File is empty.");
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${formatSize(file.size)} — too large (limit 100 MB).`);
  }
  // Just-in-time mint: a workspace can be set via the fallback paths
  // without an URL ever being minted. Try once before failing.
  if (!ctx.uploadUrl) {
    setRowPhase(handle, "uploading", "Preparing upload…");
    await ensureUploadUrl();
  }
  if (!ctx.uploadUrl) {
    throw new Error("Upload URL not ready. Reload the panel and try again.");
  }

  setRowPhase(handle, "uploading", "Uploading…");
  setRowProgress(handle, 10);

  const formData = new FormData();
  formData.append("file", file);

  // XHR (vs fetch) so the in-row progress bar tracks real upload bytes
  // rather than guessing at percentages.
  const responseText = await new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", ctx.uploadUrl!);
    xhr.upload.addEventListener("progress", (ev) => {
      if (ev.lengthComputable) {
        const pct = 10 + (ev.loaded / ev.total) * 85;
        setRowProgress(handle, pct);
      }
    });
    xhr.onerror = () => reject(new Error("Network error during upload."));
    xhr.ontimeout = () => reject(new Error("Upload timed out."));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.responseText);
      } else {
        let msg = `Upload failed (${xhr.status}).`;
        try {
          const parsed = JSON.parse(xhr.responseText) as { error?: string };
          if (parsed?.error) msg = parsed.error;
        } catch { /* response wasn't JSON */ }
        reject(new Error(msg));
      }
    };
    xhr.send(formData);
  });

  let payload: { url?: string; mediaId?: string; type?: string } = {};
  try {
    payload = JSON.parse(responseText);
  } catch {
    throw new Error("Upload returned an unexpected response.");
  }
  if (!payload.url) throw new Error("Upload returned no URL.");

  setRowProgress(handle, 100);
  setRowPhase(handle, "done", "Uploaded");

  // The upload is the user's clearest signal of which workspace they're
  // working in. Pin it as their default so the next message ("list media",
  // "what did I upload", …) doesn't get blocked on workspace ambiguity.
  persistDefaultWorkspace(ctx.workspaceId);
}

// Batch driver — builds one row per file up front so the user sees the
// full queue immediately, then uploads sequentially (parallel would race
// on Firebase auth refresh + interleave progress events). Per-file state
// lives on the row itself; the summary banner only renders when there's
// something worth saying at the batch level.
async function upload(files: FileList | File[]) {
  if (busy || collapsedAsDuplicate) return;
  if (!ctx.workspaceId) {
    showStatus("error", "Workspace context not ready. Please try again in a moment.");
    return;
  }
  const list = Array.from(files);
  if (list.length === 0) return;
  hideStatus();
  clearUploadList();
  ($("fallback-link") as HTMLElement).style.display = ctx.uploadUrl ? "" : "none";

  // Build all rows up front so the user sees the full queue immediately,
  // not rows trickling in one at a time as each previous file finishes.
  const listEl = $("upload-list");
  listEl.style.display = "";
  const handles: UploadRow[] = list.map((file) => {
    const handle = buildUploadRow(file);
    listEl.appendChild(handle.row);
    return handle;
  });

  setBusy(true);
  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < list.length; i++) {
    try {
      await uploadOne(list[i], handles[i]);
      successCount++;
    } catch (err) {
      console.error(`[upload-zone] upload failed for ${list[i].name}:`, err);
      const reason = err instanceof Error && err.message ? err.message : "Upload failed.";
      setRowProgress(handles[i], 100);
      setRowPhase(handles[i], "failed", reason);
      failCount++;
    }
  }

  setBusy(false);

  // Per-row state already tells the user which file did what. The summary
  // banner only adds value on multi-file batches or when something failed —
  // a single-file success is obvious from the green row alone.
  if (successCount > 0 && failCount === 0 && list.length > 1) {
    const noun = successCount === 1 ? "file" : "files";
    showStatus("success", `Uploaded ${successCount} ${noun}. The assistant can now find them via list_media.`);
  } else if (failCount > 0 && successCount === 0) {
    showStatus(
      "error",
      list.length === 1 ? "Upload failed — see the row above." : `All ${failCount} uploads failed — see rows above.`,
    );
  } else if (failCount > 0 && successCount > 0) {
    showStatus("error", `Uploaded ${successCount} of ${list.length}. ${failCount} failed — see rows above.`);
  }
}

// Hosts deliver the tool result as either `structuredContent` (preferred,
// preserves types) or as a JSON string in `content[0].text`. Cover both —
// the post-card picker hit the same fork and would silently drop fields if
// only one path was checked.
function readResultPayload(raw: unknown): Record<string, unknown> {
  const params = (raw ?? {}) as ToolResultParams;
  if (params.structuredContent && typeof params.structuredContent === "object") {
    return params.structuredContent as Record<string, unknown>;
  }
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch { /* not JSON — leave context unchanged */ }
  }
  return {};
}

function applyContext(raw: unknown) {
  const obj = readResultPayload(raw);

  if (typeof obj.workspaceId === "string") ctx.workspaceId = obj.workspaceId;
  if (typeof obj.uploadUrl === "string") {
    ctx.uploadUrl = obj.uploadUrl;
    ($("fallback-link") as HTMLElement).style.display = "";
    ($("fallback-anchor") as HTMLAnchorElement).href = obj.uploadUrl;
  }
  if (typeof obj.expiresAt === "number") ctx.expiresAt = obj.expiresAt;
  if (Array.isArray(obj.workspaces)) {
    ctx.workspaces = (obj.workspaces as Array<Record<string, unknown>>)
      .filter((w) => typeof w?.id === "string")
      .map((w) => ({ id: w.id as string, name: typeof w.name === "string" ? w.name : "(unnamed)" }));
  }
  if (typeof obj.panelId === "string") ctx.panelId = obj.panelId;
  if (typeof obj.isDuplicate === "boolean") ctx.isDuplicate = obj.isDuplicate;

  // Once we know the panelId, decide whether this iframe is a duplicate.
  // The server flags it via `isDuplicate`; we also defensively check the
  // sessionStorage claim — covers the case where the server forgot
  // (e.g., the dedup cache was evicted before the second call).
  if (!collapsedAsDuplicate && ctx.panelId) {
    const existing = readPanelClaim(ctx.panelId);
    if (ctx.isDuplicate || (existing && existing.instanceId !== INSTANCE_ID)) {
      collapseAsDuplicate();
      return;
    }
    writePanelClaim(ctx.panelId);
  }

  syncWorkspaceUi();
}

function collapseAsDuplicate() {
  collapsedAsDuplicate = true;
  $("loading").style.display = "none";
  $("ws-picker").style.display = "none";
  $("dropzone").style.display = "none";
  $("upload-list").style.display = "none";
  $("status").style.display = "none";
  $("fallback-link").style.display = "none";
  $("duplicate-notice").style.display = "";
  // Strip the workspace header — there's nothing to show for a stub.
  const header = document.querySelector<HTMLElement>(".antwork-ws-header");
  if (header) header.style.display = "none";
}

// Show / hide the workspace picker + drop-zone based on whether we have a
// committed workspace yet. A committed workspace means upload calls have a
// concrete `workspace_id` to send (no ambiguity at the tool layer). The
// loading state stays up until we've seen one of: a workspaceId, a
// workspaces[] picker, or the defensive list_workspaces fallback.
function syncWorkspaceUi() {
  const loading = $("loading");
  const dropzone = $("dropzone");
  const wsPicker = $("ws-picker");
  const wsOptions = $("ws-options");

  if (ctx.workspaceId) {
    wsHeader.setWorkspaceId(ctx.workspaceId);
    loading.style.display = "none";
    wsPicker.style.display = "none";
    dropzone.style.display = "";
    return;
  }
  if (ctx.workspaces && ctx.workspaces.length > 0) {
    loading.style.display = "none";
    if (ctx.workspaces.length === 1) {
      // Auto-pick a sole workspace so the user doesn't see a picker with
      // exactly one option.
      ctx.workspaceId = ctx.workspaces[0].id;
      wsPicker.style.display = "none";
      dropzone.style.display = "";
      return;
    }
    wsPicker.style.display = "";
    dropzone.style.display = "none";
    if (!wsOptions.dataset.rendered) {
      renderWorkspaceOptions();
    }
    return;
  }
  // Nothing yet — keep the loading state up; a fallback fetch is in flight
  // (see scheduleWorkspaceFallback).
  loading.style.display = "";
  wsPicker.style.display = "none";
  dropzone.style.display = "none";
}

let fallbackScheduled = false;

// If the host never pushes a tool result (race, dropped notification, or a
// client that doesn't relay them), pull the workspace list ourselves so the
// iframe is still useful. Idempotent — only runs once per mount.
function scheduleWorkspaceFallback() {
  if (fallbackScheduled) return;
  fallbackScheduled = true;
  setTimeout(async () => {
    if (collapsedAsDuplicate) return;
    if (ctx.workspaceId || (ctx.workspaces && ctx.workspaces.length > 0)) return;
    try {
      const res = await callServerTool<unknown>("list_workspaces", {});
      const obj = readResultPayload(res);
      if (Array.isArray(obj.workspaces)) {
        ctx.workspaces = (obj.workspaces as Array<Record<string, unknown>>)
          .filter((w) => typeof w?.id === "string")
          .map((w) => ({
            id: w.id as string,
            name: typeof w.name === "string" ? w.name : "(unnamed)",
          }));
        if (typeof obj.defaultWorkspaceId === "string" && obj.defaultWorkspaceId) {
          ctx.workspaceId = obj.defaultWorkspaceId;
        }
      }
      syncWorkspaceUi();
    } catch (err) {
      console.error("[upload-zone] list_workspaces fallback failed:", err);
      const loading = $("loading");
      loading.textContent =
        "Couldn't load your workspaces. Reload this iframe (or ask the assistant to call start_media_upload again).";
    }
  }, 1200);
}

function renderWorkspaceOptions() {
  const wsOptions = $("ws-options");
  wsOptions.innerHTML = "";
  for (const ws of ctx.workspaces || []) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ws-pill";
    btn.textContent = ws.name;
    btn.addEventListener("click", () => void chooseWorkspace(ws, btn));
    wsOptions.appendChild(btn);
  }
  wsOptions.dataset.rendered = "1";
}

async function chooseWorkspace(ws: WorkspaceOption, btn: HTMLButtonElement) {
  if (busy) return;
  const allBtns = Array.from(($("ws-options") as HTMLElement).querySelectorAll<HTMLButtonElement>(".ws-pill"));
  allBtns.forEach((b) => b.classList.toggle("selected", b === btn));
  ctx.workspaceId = ws.id;
  ctx.uploadUrl = undefined;
  ($("fallback-link") as HTMLElement).style.display = "none";
  // Pin the chosen workspace as the user's default so the next message
  // ("list media", "what did I upload", …) doesn't have to re-prompt for
  // workspace selection. Fire-and-forget — the iframe state is already
  // updated locally; the persist just teaches subsequent tool calls.
  persistDefaultWorkspace(ws.id);

  // Mint a workspace-bound upload URL. Multipart POST needs a real HMAC
  // token in the URL; we use the non-UI helper rather than re-calling
  // start_media_upload (which would re-render this iframe).
  showStatus("muted", "Preparing upload…");
  try {
    const res = await callServerTool<unknown>("get_media_upload_url", { workspace_id: ws.id });
    const obj = readResultPayload(res);
    if (typeof obj.uploadUrl === "string") {
      ctx.uploadUrl = obj.uploadUrl;
      ($("fallback-link") as HTMLElement).style.display = "";
      ($("fallback-anchor") as HTMLAnchorElement).href = obj.uploadUrl;
      hideStatus();
    } else {
      const errMsg = typeof obj.error === "string" ? obj.error : "Couldn't prepare upload URL.";
      showStatus("error", errMsg);
    }
  } catch (err) {
    console.error("[upload-zone] get_media_upload_url failed:", err);
    showStatus("error", "Couldn't prepare upload URL. Reload the panel to retry.");
  }

  syncWorkspaceUi();
}

// Workspace IDs we've already persisted as the user's default this session.
// Avoids spamming set_default_workspace on every upload when nothing changed.
const _persistedDefaults = new Set<string>();

function persistDefaultWorkspace(id: string | undefined) {
  if (!id || _persistedDefaults.has(id)) return;
  _persistedDefaults.add(id);
  callServerTool<unknown>("set_default_workspace", { workspace_id: id }).catch((err) => {
    console.warn("[upload-zone] set_default_workspace failed:", err);
    _persistedDefaults.delete(id);
  });
}

$("wrapper").classList.add("ready");

onToolResult((params) => {
  applyContext(params);
});

// Defensive fallback in case the host doesn't push the result to this
// iframe in time (or at all). Fires once after a short delay if we still
// have no workspace context.
scheduleWorkspaceFallback();

const fileInput = $("file") as HTMLInputElement;
const dropzone = $("dropzone") as HTMLLabelElement;

fileInput.addEventListener("change", () => {
  const files = fileInput.files;
  // Capture before clearing — `files` is live and resets when we reset
  // the input. Without the array snapshot, multi-select would lose all
  // entries on the next line.
  const snapshot = files ? Array.from(files) : [];
  fileInput.value = "";
  if (snapshot.length > 0) void upload(snapshot);
});

dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragging");
});
dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("dragging");
});
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragging");
  const files = e.dataTransfer?.files;
  if (files && files.length > 0) void upload(Array.from(files));
});

connect({ appInfo: { name: "Antwork Upload Zone", version: "1.0.0" } });
