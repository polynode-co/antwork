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

function setProgress(loaded: number, total: number, label: string) {
  $("progress-row").style.display = "";
  ($("progress-label") as HTMLElement).textContent = label;
  const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
  ($("progress-bar") as HTMLElement).style.width = `${pct}%`;
}

function hideProgress() {
  $("progress-row").style.display = "none";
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

async function upload(file: File) {
  if (busy) return;
  if (!ctx.workspaceId) {
    // Should be unreachable — the drop-zone is gated behind workspace
    // resolution by syncWorkspaceUi — but stay defensive.
    showStatus("error", "Workspace context not ready. Please try again in a moment.");
    return;
  }
  hideStatus();

  if (!file.size) {
    showStatus("error", "File is empty.");
    return;
  }
  if (file.size > MAX_INLINE_BYTES) {
    const fallback = ctx.uploadUrl;
    showStatus(
      "error",
      `File is ${formatSize(file.size)} — too large to upload in chat (limit 25 MB). ` +
        (fallback ? "Use the browser link below to upload from a separate tab." : ""),
    );
    if (fallback) {
      ($("fallback-link") as HTMLElement).style.display = "";
      ($("fallback-anchor") as HTMLAnchorElement).href = fallback;
    }
    return;
  }

  setBusy(true);
  showStatus("muted", `Reading ${file.name} (${formatSize(file.size)})…`);
  setProgress(0, file.size, "Reading file…");

  let base64: string;
  try {
    base64 = await readAsBase64(file, (loaded, total) => setProgress(loaded, total, "Reading file…"));
  } catch (err) {
    setBusy(false);
    hideProgress();
    console.error("[upload-zone] FileReader failed:", err);
    showStatus("error", "Couldn't read the file. Try a different one.");
    return;
  }

  setProgress(file.size, file.size, "Uploading to Antwork…");
  showStatus("muted", `Uploading ${file.name}…`);

  try {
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

    // The server returns `{success, url, mediaId, type}`. Some hosts pass
    // it through as `structuredContent`, others wrap it inside
    // `content[0].text` as a JSON string. Cover both with the same helper
    // applyContext uses.
    const obj = readResultPayload(result);
    const uploadedUrl = typeof obj.url === "string" ? obj.url : "";
    if (!uploadedUrl) throw new Error("Upload returned no URL.");

    setBusy(false);
    hideProgress();
    showStatus(
      "success",
      `Uploaded ${file.name}. The assistant can now find it via list_media.`,
    );
  } catch (err) {
    setBusy(false);
    hideProgress();
    console.error("[upload-zone] upload failed:", err);
    const msg = err instanceof Error && err.message ? err.message : "Upload failed.";
    showStatus("error", msg);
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
  syncWorkspaceUi();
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
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (file) void upload(file);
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
  const file = e.dataTransfer?.files?.[0];
  if (file) void upload(file);
});

connect({ appInfo: { name: "Antwork Upload Zone", version: "1.0.0" } });
