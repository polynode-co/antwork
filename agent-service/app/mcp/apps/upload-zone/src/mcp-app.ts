// Antwork upload-zone MCP App.
//
// Renders an in-chat drop-zone iframe that surfaces when start_media_upload
// is called. The user picks/drops a file, we read it as base64, and call
// upload_media via callServerTool. The base64 payload travels over the
// MCP-Apps host bridge (postMessage → tools/call) — that channel is not
// part of the LLM's conversation context, so even a multi-MB file doesn't
// burn tokens. start_media_upload's structuredContent carries the target
// workspace_id and a fallback uploadUrl (used when the host doesn't render
// MCP-App resources or when the user prefers a separate browser tab).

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
}

// Surfaced inline byte cap mirrors the upload_media tool itself; anything
// larger should go through the URL fallback (the model isn't asked to
// re-route — we just refuse the in-chat upload and point the user at the
// fallback link).
const MAX_INLINE_BYTES = 25 * 1024 * 1024;

let ctx: UploadZoneContext = {};
let busy = false;

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`element #${id} missing`);
  return el;
}

function readAsBase64(file: File, onProgress?: (loaded: number, total: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    if (onProgress) {
      reader.onprogress = (ev) => {
        if (ev.lengthComputable) onProgress(ev.loaded, ev.total);
      };
    }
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

// Upload one file end-to-end, mutating its row's progress bar + status
// as it moves through phases. Throws on failure so the batch driver can
// collect errors across files. On failure, the row stays visible with
// red styling and the error message in the status slot, so the user can
// see exactly which file went wrong without scanning a separate banner.
async function uploadOne(file: File, handle: UploadRow): Promise<void> {
  if (!file.size) throw new Error("File is empty.");
  if (file.size > MAX_INLINE_BYTES) {
    throw new Error(
      `${formatSize(file.size)} — too large (limit 25 MB).` +
        (ctx.uploadUrl ? " Use the browser link below for large files." : ""),
    );
  }

  setRowPhase(handle, "reading", "Reading…");
  setRowProgress(handle, 0);

  let base64: string;
  try {
    base64 = await readAsBase64(file, (loaded, total) => {
      // Reading is roughly half the perceived work; cap the bar at 50%
      // during read so the upload phase has visible room to fill the rest.
      const pct = total > 0 ? (loaded / total) * 50 : 0;
      setRowProgress(handle, pct);
    });
  } catch (err) {
    console.error("[upload-zone] FileReader failed:", err);
    throw new Error("Couldn't read the file.");
  }

  setRowPhase(handle, "uploading", "Uploading…");
  setRowProgress(handle, 60);

  const args: Record<string, unknown> = {
    image_base64: base64,
    mime_type: file.type || "application/octet-stream",
  };
  if (ctx.workspaceId) args.workspace_id = ctx.workspaceId;

  const result = await callServerTool<{
    structuredContent?: { url?: string; mediaId?: string; type?: string; error?: string };
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
  }>("upload_media", args);

  const errMsg = describeToolError(result);
  if (errMsg) throw new Error(errMsg);

  const obj = readResultPayload(result);
  const uploadedUrl = typeof obj.url === "string" ? obj.url : "";
  if (!uploadedUrl) throw new Error("Upload returned no URL.");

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
  if (busy) return;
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

  syncWorkspaceUi();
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

function chooseWorkspace(ws: WorkspaceOption, btn: HTMLButtonElement) {
  if (busy) return;
  // Setting ctx.workspaceId locally is enough — upload_media accepts a
  // workspace_id argument, so we don't need to round-trip through
  // start_media_upload again. (We skip re-calling that tool because it
  // carries a `_meta.ui.resourceUri`, and a callServerTool to a UI-tool
  // can cause the host to re-mount the iframe.)
  const allBtns = Array.from(($("ws-options") as HTMLElement).querySelectorAll<HTMLButtonElement>(".ws-pill"));
  allBtns.forEach((b) => b.classList.toggle("selected", b === btn));
  ctx.workspaceId = ws.id;
  // The URL fallback would need a per-workspace HMAC token, which we don't
  // have here; hide the "open in browser" option in this case. Users who
  // need it can ask the assistant to call start_media_upload again with
  // workspace_id explicitly set.
  ctx.uploadUrl = undefined;
  ($("fallback-link") as HTMLElement).style.display = "none";
  // Pin the chosen workspace as the user's default so the next message
  // ("list media", "what did I upload", …) doesn't have to re-prompt for
  // workspace selection. Fire-and-forget — the iframe state is already
  // updated locally; the persist just teaches subsequent tool calls.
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

connect({ appInfo: { name: "Antwork Upload Zone", version: "1.0.0" } });
