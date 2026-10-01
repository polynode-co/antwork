// One card for several versions of the same post.
//
// create_post(variants=[...]) saves each version as its own draft and returns
// them together. This strip flips the single card between them, and "Keep
// this version" deletes the other drafts so the user is left with one post,
// not a set to clean up by hand.

import { callServerTool, reportUiError, ToolResultError } from "../../_shared/ui-bridge";
import { mountPostCard, type PostCardController, type PostPayload } from "../../_shared/post-card";

export interface Variant {
  label: string;
  post: PostPayload | null;
  /** Set when that version could not be saved; it has no draft behind it. */
  error?: string;
}

export function readVariants(raw: unknown): Variant[] {
  if (!Array.isArray(raw)) return [];
  const out: Variant[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as PostPayload & { label?: unknown; error?: unknown };
    const label = typeof e.label === "string" ? e.label : String.fromCharCode(65 + out.length);
    if (typeof e.error === "string" && e.error) {
      out.push({ label, post: null, error: e.error });
    } else if (e.postId || e.id) {
      out.push({ label, post: e });
    }
  }
  return out;
}

function idOf(p: PostPayload | null): string | null {
  return p ? p.id || p.postId || null : null;
}

function hookOf(p: PostPayload | null): string {
  const first = (p?.text || "").split("\n").find((l) => l.trim()) ?? "";
  return first.length > 48 ? first.slice(0, 47).trimEnd() + "…" : first;
}

function toolError(result: unknown): string | null {
  const r = (result ?? {}) as { structuredContent?: { error?: unknown }; content?: Array<{ type: string; text?: string }> };
  if (r.structuredContent && typeof r.structuredContent.error === "string") return r.structuredContent.error;
  const tc = r.content?.find((c) => c.type === "text");
  if (tc?.text) {
    try {
      const parsed = JSON.parse(tc.text) as { error?: unknown };
      if (typeof parsed.error === "string") return parsed.error;
    } catch {
      // error-reporting: log-only — probes a text block that may not be JSON.
    }
  }
  return null;
}

export function mountVariantSwitcher(
  container: HTMLElement,
  variants: Variant[],
): PostCardController & { receive: (post: PostPayload) => void } {
  let active = Math.max(0, variants.findIndex((v) => v.post));
  let kept = false;
  let confirming = false;
  let busy = false;
  let problem: string | null = null;

  container.innerHTML = "";
  const stack = document.createElement("div");
  stack.className = "pp-stack";
  const bar = document.createElement("div");
  bar.className = "pp-variants";
  const cardHost = document.createElement("div");
  cardHost.className = "pp-card-host";
  stack.append(bar, cardHost);
  container.appendChild(stack);

  const first = variants[active].post!;
  const card = mountPostCard(cardHost, first, {
    editable: true,
    onSaved: (p) => {
      variants[active].post = p;
      renderBar();
    },
  });

  function others(): Variant[] {
    return variants.filter((v, i) => i !== active && v.post);
  }

  function select(i: number) {
    // A save still running belongs to this version; switching now would let
    // it land on the card after the next one is showing.
    if (i === active || !variants[i].post || card.isBusy()) return;
    active = i;
    confirming = false;
    problem = null;
    card.update(variants[i].post!);
    renderBar();
  }

  async function keepActive() {
    busy = true;
    problem = null;
    renderBar();
    const failed: Variant[] = [];
    for (const v of others()) {
      try {
        const result = await callServerTool("delete_post", { post_id: idOf(v.post) });
        const err = toolError(result);
        if (err) throw new ToolResultError(err);
        v.post = null;
      } catch (e) {
        reportUiError(e, "post_preview.keep_variant");
        failed.push(v);
      }
    }
    busy = false;
    confirming = false;
    if (failed.length) {
      problem = `Couldn't delete version ${failed.map((v) => v.label).join(", ")}. Delete it from the posts list instead.`;
    } else {
      kept = true;
    }
    renderBar();
  }

  function renderBar() {
    bar.innerHTML = "";
    if (kept) {
      bar.hidden = true;
      return;
    }
    const tabs = document.createElement("div");
    tabs.className = "pp-variant-tabs";
    tabs.setAttribute("role", "tablist");
    variants.forEach((v, i) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "pp-variant-tab" + (i === active ? " is-active" : "");
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(i === active));
      tab.disabled = !v.post || busy;
      const label = document.createElement("span");
      label.className = "pp-variant-label";
      label.textContent = v.label;
      const hook = document.createElement("span");
      hook.className = "pp-variant-hook";
      hook.textContent = v.post ? hookOf(v.post) : v.error ? "Not saved" : "Deleted";
      tab.append(label, hook);
      tab.addEventListener("click", () => select(i));
      tabs.appendChild(tab);
    });
    bar.appendChild(tabs);

    const rest = others().length;
    const actions = document.createElement("div");
    actions.className = "pp-variant-actions";
    if (rest > 0 && !confirming) {
      const keep = document.createElement("button");
      keep.type = "button";
      keep.className = "pp-link";
      keep.textContent = `Keep ${variants[active].label}`;
      keep.disabled = busy;
      keep.addEventListener("click", () => { confirming = true; renderBar(); });
      actions.appendChild(keep);
    } else if (confirming) {
      const q = document.createElement("span");
      q.className = "pp-variant-question";
      q.textContent = `Delete the other ${rest === 1 ? "draft" : `${rest} drafts`}?`;
      const no = document.createElement("button");
      no.type = "button";
      no.className = "pp-link";
      no.textContent = "Cancel";
      no.disabled = busy;
      no.addEventListener("click", () => { confirming = false; renderBar(); });
      const yes = document.createElement("button");
      yes.type = "button";
      yes.className = "pp-link pp-link-danger";
      yes.textContent = busy ? "Deleting…" : "Delete";
      yes.disabled = busy;
      yes.addEventListener("click", () => { void keepActive(); });
      actions.append(q, no, yes);
    }
    bar.appendChild(actions);
    if (problem) {
      const p = document.createElement("div");
      p.className = "pp-variant-problem";
      p.textContent = problem;
      bar.appendChild(p);
    }
  }

  renderBar();

  function receive(p: PostPayload) {
    const i = variants.findIndex((v) => idOf(v.post) === idOf(p));
    if (i < 0) return;
    variants[i].post = p;
    if (i === active) card.update(p);
    renderBar();
  }

  return {
    update: receive,
    receive,
    isBusy: () => card.isBusy(),
    destroy() {
      card.destroy();
      container.innerHTML = "";
    },
  };
}
