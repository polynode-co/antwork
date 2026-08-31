import "./back-bar.css";

/**
 * The header of a detail page: one back control, optional context on the right.
 *
 * Shared because three apps grew the same detail view independently and would
 * otherwise grow three back buttons that agree by accident. The label matters —
 * "Back" alone tells you a direction; "Posts" tells you where you land, which
 * is the only question someone two levels deep actually has.
 */

const ICON_CHEVRON_LEFT =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';

export interface BackBarOptions {
  /** Where Back returns to, named: "Posts", "Calendar", "Library". */
  to: string;
  /** Quiet right-hand note — what this page is showing. */
  context?: string;
  onBack: () => void;
}

/**
 * The control on its own, for a surface that already has a strip to put it in.
 *
 * The post card's meta bar is that surface: it is the page's own header, so it
 * takes the button rather than growing a second bar above itself.
 */
export function buildBackButton(to: string, onBack: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "back-btn";
  btn.setAttribute("aria-label", `Back to ${to}`);
  btn.innerHTML = ICON_CHEVRON_LEFT;
  const label = document.createElement("span");
  label.textContent = to;
  btn.appendChild(label);
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onBack();
  });
  return btn;
}

export function buildBackBar(opts: BackBarOptions): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "back-bar";
  bar.appendChild(buildBackButton(opts.to, opts.onBack));

  const spacer = document.createElement("span");
  spacer.className = "back-bar-spacer";
  bar.appendChild(spacer);

  if (opts.context) {
    const ctx = document.createElement("span");
    ctx.className = "back-bar-context";
    ctx.textContent = opts.context;
    bar.appendChild(ctx);
  }

  return bar;
}
