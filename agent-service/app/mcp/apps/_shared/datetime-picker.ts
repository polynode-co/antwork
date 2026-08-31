// Date + time picker for the MCP-app editors.
//
// A plain-DOM port of `src/components/workspace/compose/date-time-picker.tsx`.
// The post card used to schedule through a bare `<input type="datetime-local">`,
// which hands the user Chrome's own blue calendar — a different typeface, a
// different accent and a different grid from the one the same person sees on
// the compose page, and nothing about it is styleable.
//
// Two triggers, a month grid, and the analog clock face with its AM/PM
// segment. The clock geometry is copied from that file rather than re-derived,
// so the two faces are the same face.
//
// The panel FLOATS over the card. It used to expand inline under the triggers,
// which was the only thing that worked while the panel lived inside
// `.card-shell` — that box is `overflow: hidden`, so an absolutely-positioned
// child is clipped by it. The fix is not to un-clip the shell but to parent the
// panel one level above it, on `.post-card-root`, which is `position: relative`
// and clips nothing. Out of flow it adds no height, so opening the calendar no
// longer pushes the action bar down and grows the host iframe by ~340px.

import "./datetime-picker.css";

const CLOCK_SIZE = 232;
const CENTER = CLOCK_SIZE / 2;
const NUMBER_RADIUS = 86;
const DOT_RADIUS = 104;

// The compose page hard-codes these as hex because Tailwind never sees SVG
// presentation attributes. Here they are tokens: this iframe also renders on
// hosts in dark mode, where a #FAF7F1 disc is a floodlight in the middle of
// the panel. `fill`/`stroke` are real CSS properties, so var() resolves.
const FACE = "var(--bg)";
const RULE = "var(--border)";
const TICK_MAJOR = "var(--text-meta)";
const TICK_MINOR = "var(--border-2)";
const FLAME = "var(--accent)";
const INK = "var(--text)";
/** The selected number sits on the accent fill in both themes. */
const ON_ACCENT = "#FFFFFF";

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

/** Default time when a date is picked before a time ever was. */
const DEFAULT_TIME = "09:00";

const SVG_NS = "http://www.w3.org/2000/svg";

const ICON_CALENDAR =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
const ICON_CLOCK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

function h(tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const kid of kids) node.append(typeof kid === "string" ? document.createTextNode(kid) : kid);
  return node;
}

function svg(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Sunday-first, except where the host's locale starts the week on Monday. */
function weekStartsMonday(): boolean {
  const lang = (typeof navigator !== "undefined" && navigator.language) || "en";
  return !/^en(-US)?$|^en-(PH|CA)$/i.test(lang) && !/^(ja|ko|zh|he|ar)/i.test(lang);
}

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

/** "YYYY-MM-DDTHH:MM" → its two halves. Either may be empty. */
function splitLocal(value: string): { date: string; time: string } {
  const [date = "", time = ""] = (value || "").split("T");
  return { date, time: time.slice(0, 5) };
}

function dateFromKey(key: string): Date | null {
  if (!key) return null;
  const d = new Date(`${key}T00:00:00`);
  return isNaN(d.getTime()) ? null : d;
}

function keyOf(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export interface DateTimePickerHandle {
  /** Re-read `value` and repaint the triggers without closing an open panel. */
  setValue(next: string): void;
  /** Close any open panel. */
  close(): void;
}

/**
 * Mount the control into `host`.
 *
 * `value` and every `onChange` payload are HTML `datetime-local` strings
 * ("YYYY-MM-DDTHH:MM"), so this drops straight into code that already stored
 * the native input's value — no new format to convert at the call sites.
 */
export function mountDateTimePicker(
  host: HTMLElement,
  opts: {
    value: string;
    onChange: (next: string) => void;
    /** Earliest selectable day. Defaults to today — you cannot schedule a post
     *  into the past, and the compose picker refuses it too. */
    minDate?: Date;
  },
): DateTimePickerHandle {
  let value = opts.value || "";
  let open: "date" | "time" | null = null;
  // The month the grid is showing, which is not the selected month once the
  // user pages away from it.
  let viewMonth = (dateFromKey(splitLocal(value).date) ?? new Date());
  viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);

  const min = opts.minDate ?? startOfToday();

  const root = h("div", { class: "dtp" });
  const dateBtn = h("button", { class: "dtp-trigger", type: "button" }) as HTMLButtonElement;
  const timeBtn = h("button", { class: "dtp-trigger", type: "button" }) as HTMLButtonElement;
  // `data-mcp-modal` is the ui-bridge's marker for out-of-flow content: it
  // folds the panel's rendered height into the size the iframe reports. Placed
  // as below it never needs to — the panel is laid out inside the card's own
  // box — but a card shorter than the panel would otherwise clip it silently.
  const pop = h("div", { class: "dtp-pop", "data-mcp-modal": "" });
  const panel = h("div", { class: "dtp-panel" });
  pop.appendChild(panel);
  root.append(dateBtn, timeBtn);
  host.appendChild(root);

  /**
   * The card this picker belongs to. The popover is parented here rather than
   * to `host`, because everything between the two is inside `.card-shell` and
   * that box is `overflow: hidden`.
   *
   * Resolved on open, not at mount: the caller builds the whole schedule row
   * and appends it afterwards, so at mount time `host` is still detached and
   * `closest()` answers null. Falling back to `host` then parents the panel
   * inside the clipped shell AND measures against a 48px-tall row, which puts
   * the panel wherever that arithmetic lands.
   */
  function layerOf(): HTMLElement {
    return (host.closest(".post-card-root") as HTMLElement | null) ?? host;
  }

  /** Gap between a trigger and the panel it opens. */
  const GAP = 6;
  let dismissBound = false;

  /**
   * Put the panel under its trigger, or above it when it would spill past the
   * bottom of the card.
   *
   * Staying inside the card's box is the point: an absolutely-positioned child
   * that overflows its containing block still enlarges the scrollable area the
   * ui-bridge measures, which is the vertical growth this replaced.
   */
  function place() {
    if (!open) return;
    const trigger = open === "date" ? dateBtn : timeBtn;
    const layerRect = layerOf().getBoundingClientRect();
    const trigRect = trigger.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();

    let top = trigRect.bottom - layerRect.top + GAP;
    if (top + popRect.height > layerRect.height) {
      const above = trigRect.top - layerRect.top - popRect.height - GAP;
      top = above >= 0 ? above : Math.max(0, layerRect.height - popRect.height);
    }

    const left = Math.max(
      0,
      Math.min(trigRect.left - layerRect.left, layerRect.width - popRect.width),
    );

    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;
  }

  function onOutsidePointerDown(event: Event) {
    const target = event.target as Node | null;
    if (!target) return;
    // The triggers toggle themselves on `click`; closing here as well would
    // land both and reopen the panel the same tap just closed.
    if (pop.contains(target) || dateBtn.contains(target) || timeBtn.contains(target)) return;
    setOpen(null);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") setOpen(null);
  }

  function bindDismiss(on: boolean) {
    if (on === dismissBound) return;
    dismissBound = on;
    const fn = on ? "addEventListener" : "removeEventListener";
    // Capture, so a handler inside the card that stops propagation cannot
    // strand the panel open.
    document[fn]("pointerdown", onOutsidePointerDown, true);
    document[fn]("keydown", onKeyDown as EventListener);
    window[fn]("resize", place);
    window[fn]("scroll", place, true);
  }

  function commit(next: string) {
    value = next;
    paintTriggers();
    opts.onChange(next);
  }

  function paintTriggers() {
    const { date, time } = splitLocal(value);
    const d = dateFromKey(date);

    dateBtn.innerHTML = ICON_CALENDAR;
    dateBtn.classList.toggle("placeholder", !d);
    dateBtn.classList.toggle("open", open === "date");
    dateBtn.append(
      h(
        "span",
        { class: "dtp-value" },
        d
          ? d.toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : "Pick a date",
      ),
    );

    timeBtn.innerHTML = ICON_CLOCK;
    timeBtn.classList.toggle("placeholder", !time);
    timeBtn.classList.toggle("open", open === "time");
    timeBtn.append(
      h(
        "span",
        { class: "dtp-value" },
        time
          ? new Date(`2000-01-01T${time}`).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            })
          : "Pick a time",
      ),
    );
  }

  function setOpen(next: "date" | "time" | null) {
    open = next;
    panel.innerHTML = "";
    if (!next) {
      pop.remove();
      bindDismiss(false);
      paintTriggers();
      return;
    }
    panel.appendChild(h("div", { class: "dtp-accent" }));
    panel.appendChild(next === "date" ? buildCalendar() : buildClock());
    // It has no size until it is in the tree, and `place()` measures it.
    const layer = layerOf();
    if (pop.parentElement !== layer) {
      // `renderCard()` rebuilds the schedule row — and with it this picker —
      // but not the card root, so a popover left open by a previous instance
      // would outlive the triggers that drive it. One picker per card.
      layer.querySelectorAll(".dtp-pop").forEach((stale) => stale.remove());
      layer.appendChild(pop);
    }
    place();
    bindDismiss(true);
    paintTriggers();
  }

  // ── Month grid ─────────────────────────────────────────────────────
  function buildCalendar(): HTMLElement {
    const wrap = h("div", { class: "dtp-cal" });
    const head = h("div", { class: "dtp-cal-head" });
    head.appendChild(
      h(
        "span",
        { class: "dtp-month" },
        viewMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
      ),
    );
    const nav = h("div", { class: "dtp-nav" });
    const prev = h("button", { type: "button", "aria-label": "Previous month" }, "‹") as HTMLButtonElement;
    const next = h("button", { type: "button", "aria-label": "Next month" }, "›") as HTMLButtonElement;
    prev.addEventListener("click", () => {
      viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
      setOpen("date");
    });
    next.addEventListener("click", () => {
      viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);
      setOpen("date");
    });
    nav.append(prev, next);
    head.appendChild(nav);
    wrap.appendChild(head);

    const monday = weekStartsMonday();
    const dow = monday
      ? ["M", "T", "W", "T", "F", "S", "S"]
      : ["S", "M", "T", "W", "T", "F", "S"];
    const grid = h("div", { class: "dtp-grid" });
    dow.forEach((d, i) => grid.appendChild(h("div", { class: "dtp-dow", key: String(i) }, d)));

    const first = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
    const shift = monday ? (first.getDay() + 6) % 7 : first.getDay();
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - shift);

    const selectedKey = splitLocal(value).date;
    const todayKey = keyOf(startOfToday());

    for (let i = 0; i < 42; i++) {
      const day = new Date(gridStart);
      day.setDate(gridStart.getDate() + i);
      const key = keyOf(day);
      const outside = day.getMonth() !== viewMonth.getMonth();
      const disabled = day < min;
      const btn = h(
        "button",
        {
          class:
            "dtp-day" +
            (outside ? " outside" : "") +
            (key === todayKey ? " today" : "") +
            (key === selectedKey ? " selected" : ""),
          type: "button",
        },
        String(day.getDate()),
      ) as HTMLButtonElement;
      btn.disabled = disabled;
      btn.addEventListener("click", () => {
        const time = splitLocal(value).time || DEFAULT_TIME;
        commit(`${key}T${time}`);
        setOpen(null);
      });
      grid.appendChild(btn);
      // Stop once the trailing week is entirely outside the month — a fixed
      // six-row grid leaves an empty row for most months.
      if (i >= 34 && (i + 1) % 7 === 0 && day.getMonth() !== viewMonth.getMonth()) break;
    }
    wrap.appendChild(grid);
    return wrap;
  }

  // ── Clock ──────────────────────────────────────────────────────────
  function buildClock(): HTMLElement {
    const initial = splitLocal(value).time || DEFAULT_TIME;
    const [h24, m0] = initial.split(":").map(Number);
    let hour12 = h24 % 12 || 12;
    let minute = m0;
    let pm = h24 >= 12;
    let view: "hours" | "minutes" = "hours";

    const wrap = h("div", { class: "dtp-clock" });

    const repaint = () => {
      wrap.innerHTML = "";

      const head = h("div", { class: "dtp-clock-head" });
      const readout = h("div", { class: "dtp-readout" });
      const hourSeg = h(
        "button",
        { class: "dtp-seg" + (view === "hours" ? " active" : ""), type: "button" },
        pad(hour12),
      ) as HTMLButtonElement;
      hourSeg.addEventListener("click", () => { view = "hours"; repaint(); });
      const minSeg = h(
        "button",
        { class: "dtp-seg" + (view === "minutes" ? " active" : ""), type: "button" },
        pad(minute),
      ) as HTMLButtonElement;
      minSeg.addEventListener("click", () => { view = "minutes"; repaint(); });
      readout.append(hourSeg, h("span", { class: "dtp-colon" }, ":"), minSeg);
      head.appendChild(readout);

      const ampm = h("div", { class: "dtp-ampm" });
      ([false, true] as const).forEach((isPm) => {
        const b = h(
          "button",
          { class: pm === isPm ? "on" : "", type: "button", "aria-pressed": String(pm === isPm) },
          isPm ? "PM" : "AM",
        ) as HTMLButtonElement;
        b.addEventListener("click", () => { pm = isPm; repaint(); });
        ampm.appendChild(b);
      });
      head.appendChild(ampm);
      wrap.appendChild(head);

      // Face
      const faceWrap = h("div", { class: "dtp-face" });
      const s = svg("svg", { width: CLOCK_SIZE, height: CLOCK_SIZE, viewBox: `0 0 ${CLOCK_SIZE} ${CLOCK_SIZE}` });
      s.appendChild(svg("circle", { cx: CENTER, cy: CENTER, r: CENTER - 4, fill: FACE, stroke: RULE, "stroke-width": 1 }));
      for (let i = 0; i < 60; i++) {
        const a = (i * 6 - 90) * (Math.PI / 180);
        const major = i % 5 === 0;
        s.appendChild(
          svg("circle", {
            cx: CENTER + Math.cos(a) * DOT_RADIUS,
            cy: CENTER + Math.sin(a) * DOT_RADIUS,
            r: major ? 1.5 : 1,
            fill: major ? TICK_MAJOR : TICK_MINOR,
          }),
        );
      }
      const handAngle = view === "hours" ? (hour12 % 12) * 30 : minute * 6;
      const ha = (handAngle - 90) * (Math.PI / 180);
      s.appendChild(
        svg("line", {
          x1: CENTER,
          y1: CENTER,
          x2: CENTER + Math.cos(ha) * NUMBER_RADIUS,
          y2: CENTER + Math.sin(ha) * NUMBER_RADIUS,
          stroke: FLAME,
          "stroke-width": 1.5,
        }),
      );
      s.appendChild(svg("circle", { cx: CENTER, cy: CENTER, r: 3, fill: FLAME }));

      const values = view === "hours" ? HOURS : MINUTES;
      values.forEach((v, index) => {
        const a = ((view === "hours" ? index * 30 : v * 6) - 90) * (Math.PI / 180);
        const x = CENTER + Math.cos(a) * NUMBER_RADIUS;
        const y = CENTER + Math.sin(a) * NUMBER_RADIUS;
        const on = view === "hours" ? hour12 === v : minute === v;
        const g = svg("g", { class: "dtp-num" });
        g.appendChild(
          svg("rect", {
            x: x - 15,
            y: y - 15,
            width: 30,
            height: 30,
            rx: 3,
            fill: on ? FLAME : "transparent",
            stroke: on ? "var(--ink)" : "transparent",
            "stroke-width": 1.5,
          }),
        );
        const label = svg("text", {
          x,
          y,
          "text-anchor": "middle",
          "dominant-baseline": "central",
          fill: on ? ON_ACCENT : INK,
        });
        label.textContent = view === "hours" ? String(v) : pad(v);
        g.appendChild(label);
        g.addEventListener("click", () => {
          if (view === "hours") {
            hour12 = v;
            view = "minutes";
          } else {
            minute = v;
          }
          repaint();
        });
        s.appendChild(g);
      });
      faceWrap.appendChild(s);
      wrap.appendChild(faceWrap);

      const foot = h("div", { class: "dtp-clock-foot" });
      const reset = h("button", { class: "dtp-reset", type: "button" }, "Reset") as HTMLButtonElement;
      reset.addEventListener("click", () => {
        const [rh, rm] = initial.split(":").map(Number);
        hour12 = rh % 12 || 12;
        minute = rm;
        pm = rh >= 12;
        view = "hours";
        repaint();
      });
      const apply = h("button", { class: "btn btn-primary", type: "button" }, "Apply") as HTMLButtonElement;
      apply.addEventListener("click", () => {
        const h24next = hour12 === 12 ? (pm ? 12 : 0) : pm ? hour12 + 12 : hour12;
        const date = splitLocal(value).date || keyOf(startOfToday());
        commit(`${date}T${pad(h24next)}:${pad(minute)}`);
        setOpen(null);
      });
      foot.append(reset, apply);
      wrap.appendChild(foot);
    };

    repaint();
    return wrap;
  }

  dateBtn.addEventListener("click", () => setOpen(open === "date" ? null : "date"));
  timeBtn.addEventListener("click", () => setOpen(open === "time" ? null : "time"));

  paintTriggers();

  return {
    setValue(next: string) {
      value = next || "";
      const d = dateFromKey(splitLocal(value).date);
      if (d) viewMonth = new Date(d.getFullYear(), d.getMonth(), 1);
      paintTriggers();
      if (open) setOpen(open);
    },
    close() {
      setOpen(null);
    },
  };
}
