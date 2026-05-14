// Antwork upload-zone MCP App.
//
// Workspace-level drop-zone iframe that surfaces when `start_media_upload`
// is called. Functionally identical to the post-card's "Add media" picker
// but scoped to the workspace library — uploads do NOT auto-attach to a
// post. Same upload mechanism: the iframe reads the file as base64 and
// routes it through `upload_media` over the MCP RPC channel (postMessage →
// tools/call). That avoids the host CSP's `connect-src 'self'` block on
// MCP-Apps iframes; bytes also never enter the LLM's conversation context.
//
// start_media_upload's structuredContent carries either `workspaceId`
// (resolved or default) or a `workspaces` picker for ambiguous multi-
// workspace users. The iframe renders accordingly.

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
  workspaces?: WorkspaceOption[];
}

// Server-side ceiling is 25 MB for images / PDFs, 100 MB for videos. We
// cap at 100 MB here as a client-side fail-fast; the server's
// `upload_image_to_storage` re-checks and rejects oversized payloads.
const MAX_FILE_BYTES = 100 * 1024 * 1024;

let ctx: UploadZoneContext = {};
let busy = false;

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

// Per-file row in the upload list. Direct DOM refs (rather than re-querying
// by id) since rows are batch-created and the driver mutates them in order.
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

// Read a File as a base64 string (no `data:` prefix — upload_media wants
// the raw payload). Same helper the post-card uses; centralizes the
// FileReader plumbing.
function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.onprogress = (ev) => {
      if (ev.lengthComputable && currentReadingHandle) {
        // Cap at 50% during read so the upload phase has room to fill the
        // bar to 100% — without this the progress bar jumps from 0 to
        // "Uploaded" with no visual feedback during the longer leg.
        const pct = (ev.loaded / ev.total) * 50;
        setRowProgress(currentReadingHandle, pct);
      }
    };
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("unexpected reader result"));
        return;
      }
      const comma = result.indexOf(",");
      resolve(comma === -1 ? result : result.slice(comma + 1));
    };
    reader.readAsDataURL(file);
  });
}

// Tracked here so `readFileAsBase64`'s onprogress can paint the
// currently-uploading row's bar without threading a handle through.
let currentReadingHandle: UploadRow | null = null;

function describeToolError(raw: unknown): string | null {
  const params = (raw ?? {}) as ToolResultParams & { isError?: boolean };
  const sc = params.structuredContent as { error?: string } | undefined;
  if (sc && typeof sc.error === "string" && sc.error) return sc.error;
  const tc = params.content?.find((c) => c.type === "text");
  if (tc && typeof tc.text === "string") {
    try {
      const parsed = JSON.parse(tc.text) as { error?: string };
      if (parsed?.error) return parsed.error;
    } catch { /* not JSON */ }
    if (params.isError) return tc.text;
  }
  return null;
}

// Upload one file end-to-end. Mutates the row through reading → uploading →
// done / failed. Throws on failure so the batch driver collects errors per
// file. On failure the row stays visible with red styling and the message
// in the status slot — no separate banner to scan.
async function uploadOne(file: File, handle: UploadRow): Promise<void> {
  if (!file.size) throw new Error("File is empty.");
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${formatSize(file.size)} — too large (limit 100 MB).`);
  }
  if (!ctx.workspaceId) {
    throw new Error("Workspace not selected.");
  }

  setRowPhase(handle, "reading", "Reading…");
  setRowProgress(handle, 0);

  currentReadingHandle = handle;
  let base64: string;
  try {
    base64 = await readFileAsBase64(file);
  } finally {
    currentReadingHandle = null;
  }

  setRowPhase(handle, "uploading", "Uploading…");
  setRowProgress(handle, 60);

  const mime = file.type || "application/octet-stream";
  const args: Record<string, unknown> = {
    image_base64: base64,
    mime_type: mime,
    workspace_id: ctx.workspaceId,
  };

  const result = await callServerTool<unknown>("upload_media", args);
  const errMsg = describeToolError(result);
  if (errMsg) throw new Error(errMsg);

  const payload = readResultPayload(result);
  const uploadedUrl = typeof payload.url === "string" ? payload.url : "";
  if (!uploadedUrl) throw new Error("Upload returned no URL.");

  setRowProgress(handle, 100);
  setRowPhase(handle, "done", "Uploaded");

  // The upload is the user's clearest signal of which workspace they're
  // working in. Pin it as their default so the next message ("list media",
  // …) doesn't have to re-resolve workspace ambiguity.
  persistDefaultWorkspace(ctx.workspaceId);
}

// Batch driver — builds one row per file up front so the user sees the full
// queue immediately, then uploads sequentially (parallel would race on the
// FileReader's progress events). Per-file state lives on the row itself;
// the summary banner only renders when something worth saying at the batch
// level happens.
async function upload(files: FileList | File[]) {
  if (busy) return;
  if (!ctx.workspaceId) {
    showStatus("error", "Workspace context not ready. Please try again in a moment.");
    return;
  }
  const list = Array.from(files);
  if (list.length === 0) return;
  hideStatus();
  clearUploadList();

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
// hosts that wrap responses would otherwise silently drop fields.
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
  if (Array.isArray(obj.workspaces)) {
    ctx.workspaces = (obj.workspaces as Array<Record<string, unknown>>)
      .filter((w) => typeof w?.id === "string")
      .map((w) => ({ id: w.id as string, name: typeof w.name === "string" ? w.name : "(unnamed)" }));
  }

  syncWorkspaceUi();
}

// Show / hide picker vs. drop-zone based on whether we have a committed
// workspace yet. The loading state stays up until we've seen one of:
// `workspaceId`, a `workspaces[]` picker, or the defensive fallback fetch.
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
  // Nothing yet — keep the loading state up; the defensive fallback fetch
  // is in flight (see scheduleWorkspaceFallback).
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
    btn.addEventListener("click", () => chooseWorkspace(ws, btn));
    wsOptions.appendChild(btn);
  }
  wsOptions.dataset.rendered = "1";
}

function chooseWorkspace(ws: WorkspaceOption, btn: HTMLButtonElement) {
  if (busy) return;
  const allBtns = Array.from(($("ws-options") as HTMLElement).querySelectorAll<HTMLButtonElement>(".ws-pill"));
  allBtns.forEach((b) => b.classList.toggle("selected", b === btn));
  ctx.workspaceId = ws.id;
  // Pin the chosen workspace as the user's default so the next message
  // doesn't have to re-prompt for workspace selection. Fire-and-forget —
  // the iframe state is already updated locally; persist just teaches
  // subsequent tool calls.
  persistDefaultWorkspace(ws.id);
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

connect({ appInfo: { name: "Antwork Upload Zone", version: "2.0.0" } });
