/**
 * TravisSelect — lightweight accessible popover menu (replaces native <select>).
 * Plain / field / boxed triggers; fixed popover portaled to body (no OS chrome).
 */
const CHECK = `<svg class="travis-select-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>`;
const CHEV = `<span class="travis-select-chev" aria-hidden="true">⌄</span>`;

const instances = new WeakMap();
/** @type {Set<TravisSelectCtl>} */
const live = new Set();
/** @type {TravisSelectCtl | null} */
let openCtl = null;

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function labelFor(options, value) {
  const hit = (options || []).find((o) => String(o.value) === String(value));
  return hit ? hit.label : (options?.[0]?.label || "");
}

/**
 * @param {{
 *   id?: string,
 *   name?: string,
 *   className?: string,
 *   variant?: "plain" | "field" | "boxed",
 *   align?: "start" | "end",
 *   ariaLabel?: string,
 *   value?: string,
 *   options: { value: string|number, label: string }[],
 *   attrs?: Record<string, string>,
 * }} cfg
 */
export function travisSelectHtml(cfg) {
  const variant = cfg.variant || "plain";
  const align = cfg.align || "end";
  const options = cfg.options || [];
  const value = cfg.value != null ? String(cfg.value) : String(options[0]?.value ?? "");
  const label = labelFor(options, value);
  const extra = cfg.className ? ` ${cfg.className}` : "";
  const idAttr = cfg.id ? ` id="${esc(cfg.id)}"` : "";
  const nameAttr = cfg.name ? ` data-name="${esc(cfg.name)}"` : "";
  const aria = cfg.ariaLabel ? ` aria-label="${esc(cfg.ariaLabel)}"` : "";
  const dataAttrs = Object.entries(cfg.attrs || {})
    .map(([k, v]) => ` ${esc(k)}="${esc(v)}"`)
    .join("");
  const optsJson = esc(JSON.stringify(options.map((o) => ({ value: String(o.value), label: String(o.label) }))));

  return (
    `<div class="travis-select travis-select--${esc(variant)}${extra}"${idAttr}${nameAttr}` +
    ` data-travis-select data-variant="${esc(variant)}" data-align="${esc(align)}"` +
    ` data-value="${esc(value)}" data-options="${optsJson}"${dataAttrs}>` +
    `<button type="button" class="travis-select-trigger" aria-haspopup="listbox" aria-expanded="false"${aria}>` +
    `<span class="travis-select-label">${esc(label)}</span>${CHEV}` +
    `</button></div>`
  );
}

/**
 * @typedef {{
 *   root: HTMLElement,
 *   trigger: HTMLButtonElement,
 *   panel: HTMLElement | null,
 *   list: HTMLElement | null,
 *   options: { value: string, label: string }[],
 *   align: "start" | "end",
 *   variant: string,
 *   open: boolean,
 *   activeIndex: number,
 * }} TravisSelectCtl
 */

function parseOptions(root) {
  try {
    const raw = root.getAttribute("data-options") || "[]";
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((o) => ({ value: String(o.value), label: String(o.label) }));
  } catch {
    return [];
  }
}

function ensureValueApi(root, ctl) {
  if (Object.prototype.hasOwnProperty.call(root, "value") && instances.has(root)) return;
  Object.defineProperty(root, "value", {
    configurable: true,
    enumerable: true,
    get() {
      return root.getAttribute("data-value") || "";
    },
    set(next) {
      setValue(ctl, String(next ?? ""), { emit: false, close: false });
    },
  });
}

function setValue(ctl, value, { emit = true, close = true } = {}) {
  const { root, options } = ctl;
  const next = options.some((o) => o.value === value) ? value : options[0]?.value || "";
  root.setAttribute("data-value", next);
  const labelEl = ctl.trigger.querySelector(".travis-select-label");
  if (labelEl) labelEl.textContent = labelFor(options, next);
  syncSelected(ctl);
  if (close) closeMenu(ctl);
  if (emit) {
    root.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

function syncSelected(ctl) {
  if (!ctl.list) return;
  const cur = ctl.root.getAttribute("data-value") || "";
  ctl.list.querySelectorAll("[role='option']").forEach((opt, i) => {
    const on = opt.getAttribute("data-value") === cur;
    opt.setAttribute("aria-selected", on ? "true" : "false");
    opt.classList.toggle("is-selected", on);
    if (on) ctl.activeIndex = i;
  });
}

function optionEls(ctl) {
  return ctl.list ? [...ctl.list.querySelectorAll("[role='option']")] : [];
}

function highlight(ctl, index) {
  const opts = optionEls(ctl);
  if (!opts.length) return;
  const i = Math.max(0, Math.min(opts.length - 1, index));
  ctl.activeIndex = i;
  opts.forEach((el, n) => {
    el.classList.toggle("is-active", n === i);
    if (n === i) el.setAttribute("id", ctl.root.id ? `${ctl.root.id}-opt` : "travis-select-active-opt");
    else el.removeAttribute("id");
  });
  const active = opts[i];
  if (active) {
    ctl.trigger.setAttribute("aria-activedescendant", active.id);
    active.scrollIntoView({ block: "nearest" });
  }
}

function buildPanel(ctl) {
  const panel = document.createElement("div");
  panel.className = "travis-select-popover";
  panel.setAttribute("data-travis-select-popover", "");
  panel.hidden = true;

  const list = document.createElement("div");
  list.className = "travis-select-list";
  list.setAttribute("role", "listbox");
  const aria = ctl.trigger.getAttribute("aria-label");
  if (aria) list.setAttribute("aria-label", aria);
  if (ctl.root.id) list.id = `${ctl.root.id}-list`;

  list.innerHTML = ctl.options
    .map(
      (o) =>
        `<button type="button" class="travis-select-option" role="option" data-value="${esc(o.value)}" aria-selected="false">` +
        `<span class="travis-select-option-label">${esc(o.label)}</span>` +
        `<span class="travis-select-option-check" aria-hidden="true">${CHECK}</span>` +
        `</button>`,
    )
    .join("");

  panel.appendChild(list);
  document.body.appendChild(panel);
  ctl.panel = panel;
  ctl.list = list;

  list.addEventListener("click", (e) => {
    const opt = e.target.closest("[role='option']");
    if (!opt || !list.contains(opt)) return;
    e.preventDefault();
    setValue(ctl, opt.getAttribute("data-value") || "", { emit: true, close: true });
    ctl.trigger.focus({ preventScroll: true });
  });

  list.addEventListener("pointerdown", (e) => {
    // Keep focus on trigger; avoid blur-close races on mobile.
    e.preventDefault();
  });
}

function positionPanel(ctl) {
  const panel = ctl.panel;
  const trigger = ctl.trigger;
  if (!panel || !trigger) return;

  panel.hidden = false;
  panel.style.visibility = "hidden";
  panel.style.left = "0px";
  panel.style.top = "0px";
  panel.style.maxWidth = "";
  panel.style.minWidth = "";

  const tr = trigger.getBoundingClientRect();
  const pad = 8;
  const gap = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Width: at least trigger, prefer content, cap to viewport.
  const natural = Math.max(panel.scrollWidth, tr.width, 148);
  const maxW = Math.min(280, vw - pad * 2);
  const width = Math.min(Math.max(natural, tr.width), maxW);
  panel.style.width = `${Math.round(width)}px`;
  panel.style.minWidth = `${Math.round(Math.min(tr.width, maxW))}px`;
  panel.style.maxWidth = `${Math.round(maxW)}px`;

  const pr = panel.getBoundingClientRect();
  const height = pr.height;

  let top = tr.bottom + gap;
  if (top + height > vh - pad && tr.top - gap - height >= pad) {
    top = tr.top - gap - height;
  }
  top = Math.max(pad, Math.min(top, vh - pad - height));

  let left;
  if (ctl.align === "end") {
    left = tr.right - width;
  } else {
    left = tr.left;
  }
  left = Math.max(pad, Math.min(left, vw - pad - width));

  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
  panel.style.visibility = "";
}

function onDocPointer(e) {
  if (!openCtl) return;
  const t = e.target;
  if (!(t instanceof Node)) return;
  if (openCtl.root.contains(t)) return;
  if (openCtl.panel?.contains(t)) return;
  closeMenu(openCtl);
}

function onDocKey(e) {
  if (!openCtl) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeMenu(openCtl);
    openCtl.trigger.focus({ preventScroll: true });
    return;
  }
  const opts = optionEls(openCtl);
  if (!opts.length) return;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    highlight(openCtl, openCtl.activeIndex + 1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    highlight(openCtl, openCtl.activeIndex - 1);
  } else if (e.key === "Home") {
    e.preventDefault();
    highlight(openCtl, 0);
  } else if (e.key === "End") {
    e.preventDefault();
    highlight(openCtl, opts.length - 1);
  } else if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    const opt = opts[openCtl.activeIndex];
    if (opt) setValue(openCtl, opt.getAttribute("data-value") || "", { emit: true, close: true });
    openCtl.trigger.focus({ preventScroll: true });
  }
}

function onReposition() {
  if (openCtl?.open) positionPanel(openCtl);
}

function bindGlobal() {
  if (bindGlobal.done) return;
  bindGlobal.done = true;
  document.addEventListener("pointerdown", onDocPointer, true);
  document.addEventListener("keydown", onDocKey, true);
  window.addEventListener("resize", onReposition, { passive: true });
  window.addEventListener("scroll", onReposition, true);
}
bindGlobal.done = false;

function openMenu(ctl) {
  if (ctl.open) return;
  if (openCtl && openCtl !== ctl) closeMenu(openCtl);
  if (!ctl.panel) buildPanel(ctl);
  ctl.open = true;
  openCtl = ctl;
  ctl.trigger.setAttribute("aria-expanded", "true");
  ctl.root.classList.add("is-open");
  ctl.panel.hidden = false;
  syncSelected(ctl);
  const cur = ctl.root.getAttribute("data-value") || "";
  const idx = Math.max(
    0,
    ctl.options.findIndex((o) => o.value === cur),
  );
  highlight(ctl, idx);
  positionPanel(ctl);
  // Second pass after fonts/layout settle on first open.
  requestAnimationFrame(() => {
    if (ctl.open) positionPanel(ctl);
  });
}

function closeMenu(ctl) {
  if (!ctl?.open) return;
  ctl.open = false;
  if (openCtl === ctl) openCtl = null;
  ctl.trigger.setAttribute("aria-expanded", "false");
  ctl.trigger.removeAttribute("aria-activedescendant");
  ctl.root.classList.remove("is-open");
  if (ctl.panel) ctl.panel.hidden = true;
}

export function closeAllTravisSelects() {
  for (const ctl of live) closeMenu(ctl);
}

/**
 * Mount (or remount) a TravisSelect root already in the DOM.
 * @param {HTMLElement | null} root
 */
export function mountTravisSelect(root) {
  if (!root || !(root instanceof HTMLElement)) return null;
  const existing = instances.get(root);
  if (existing) {
    // Refresh options/value if markup changed.
    existing.options = parseOptions(root);
    ensureValueApi(root, existing);
    const labelEl = existing.trigger.querySelector(".travis-select-label");
    if (labelEl) labelEl.textContent = labelFor(existing.options, root.getAttribute("data-value") || "");
    if (existing.panel) {
      existing.panel.remove();
      existing.panel = null;
      existing.list = null;
    }
    return existing;
  }

  let trigger = root.querySelector(":scope > .travis-select-trigger");
  if (!trigger) {
    const options = parseOptions(root);
    const value = root.getAttribute("data-value") || String(options[0]?.value ?? "");
    root.setAttribute("data-value", value);
    trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "travis-select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    const aria = root.getAttribute("aria-label");
    if (aria) trigger.setAttribute("aria-label", aria);
    trigger.innerHTML = `<span class="travis-select-label">${esc(labelFor(options, value))}</span>${CHEV}`;
    root.appendChild(trigger);
  }

  /** @type {TravisSelectCtl} */
  const ctl = {
    root,
    trigger,
    panel: null,
    list: null,
    options: parseOptions(root),
    align: root.getAttribute("data-align") === "start" ? "start" : "end",
    variant: root.getAttribute("data-variant") || "plain",
    open: false,
    activeIndex: 0,
  };

  if (ctl.root.id) ctl.trigger.setAttribute("aria-controls", `${ctl.root.id}-list`);

  ensureValueApi(root, ctl);
  bindGlobal();

  trigger.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (ctl.open) closeMenu(ctl);
    else openMenu(ctl);
  });

  trigger.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!ctl.open) openMenu(ctl);
      else highlight(ctl, ctl.activeIndex + (e.key === "ArrowDown" ? 1 : -1));
    } else if ((e.key === "Enter" || e.key === " ") && !ctl.open) {
      e.preventDefault();
      openMenu(ctl);
    }
  });

  instances.set(root, ctl);
  live.add(ctl);
  return ctl;
}

/** Mount every `[data-travis-select]` under `scope` (default: document). */
export function mountAllTravisSelects(scope = document) {
  const roots = scope.querySelectorAll?.("[data-travis-select]") || [];
  roots.forEach((el) => mountTravisSelect(el));
}

function destroyCtl(ctl) {
  if (!ctl) return;
  closeMenu(ctl);
  ctl.panel?.remove();
  live.delete(ctl);
  instances.delete(ctl.root);
}

/** Destroy popover nodes for selects removed from the DOM (e.g. sheet re-render). */
export function destroyTravisSelectsIn(scope) {
  if (!scope?.querySelectorAll) return;
  scope.querySelectorAll("[data-travis-select]").forEach((el) => destroyCtl(instances.get(el)));
  // Also sweep controllers whose roots were already replaced out of this scope.
  for (const ctl of [...live]) {
    if (!ctl.root.isConnected) destroyCtl(ctl);
  }
}
