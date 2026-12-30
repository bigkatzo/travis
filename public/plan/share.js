/**
 * Share Trip sheet — short code + /t/<code> link, quick share, QR, optional PIN.
 * Persists PIN prefs in localStorage (travis_demo_v2 / travis_plan_invite).
 * z-index 1600 on .share-backdrop stays above the profile picker.
 */
import qrcode from "/plan/vendor/qrcode-generator.js";

/** Stable Madrid demo share code (crypto-hash; universal Trip/Project join key). */
export const SHARE_CODE = "mad-9k4x7p2q";
/** Legacy city+year code — accepted nowhere in this sheet; join routes may alias it. */
export const SHARE_CODE_LEGACY = "MADR27";
/** @deprecated Legacy plan query slug; still recognized when parsing old links. */
export const INVITE_SLUG = "madrid-2027";
const PLAN_INVITE_KEY = "travis_plan_invite";
const DEMO_V2_KEY = "travis_demo_v2";

const SHARE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>`;
const WA_ICON = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.86 9.86 0 0 0 12.04 2Zm0 1.82c4.46 0 8.09 3.63 8.09 8.09 0 4.46-3.63 8.09-8.09 8.09-1.42 0-2.8-.37-4.01-1.07l-.29-.17-3.12.82.83-3.04-.19-.31a8.05 8.05 0 0 1-1.22-4.32c0-4.46 3.63-8.09 8.1-8.09Zm4.58 10.52c-.06-.1-.22-.16-.46-.28-.24-.12-1.42-.7-1.64-.78-.22-.08-.38-.12-.54.12-.16.24-.62.78-.76.94-.14.16-.28.18-.52.06-.24-.12-1.01-.37-1.92-1.19-.71-.63-1.19-1.41-1.33-1.65-.14-.24-.02-.37.1-.49.11-.11.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.3-.74-1.78-.2-.48-.4-.41-.54-.42h-.46c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2 0 1.18.86 2.32.98 2.48.12.16 1.69 2.58 4.1 3.62.57.25 1.02.4 1.37.51.58.18 1.1.16 1.52.1.46-.07 1.42-.58 1.62-1.14.2-.56.2-1.04.14-1.14Z"/></svg>`;
const MSG_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
const QR_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z"/><path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20h.01"/></svg>`;
const REFRESH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.9-3.9L3 10"/><path d="M3 4v6h6"/><path d="M4 13a8 8 0 0 0 14.9 3.9L21 14"/><path d="M21 20v-6h-6"/></svg>`;
const COPY_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const X_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;

const SHARE_CODE_STYLES = `
.share-code-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.share-code-pill{
  display:inline-flex;align-items:center;gap:6px;
  padding:8px 14px;border-radius:999px;
  border:1px solid color-mix(in srgb, var(--travis-green, #19C76B) 40%, transparent);
  background:color-mix(in srgb, var(--travis-green, #19C76B) 12%, transparent);
  color:var(--travis-green, #19C76B);
  font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  font-size:13px;font-weight:800;letter-spacing:0.08em;
}
.share-code-copy{
  border:1px solid var(--border);background:var(--surface);color:var(--text);
  font:inherit;font-size:12.5px;font-weight:750;
  padding:8px 12px;border-radius:999px;cursor:pointer;
}
.share-code-copy.copied{background:var(--text);color:var(--bg);border-color:var(--text)}
.share-email-row{display:flex;flex-direction:column;gap:8px;margin:14px 0 0;padding-top:12px;border-top:1px solid var(--border)}
.share-email-label{font-size:12px;font-weight:700;color:var(--muted)}
.share-email-fields{display:flex;gap:8px}
.share-email-input{
  flex:1;min-width:0;height:42px;padding:0 12px;border-radius:14px;
  border:1px solid var(--border);background:var(--surface);color:var(--text);
  font:inherit;font-size:14px;
}
.share-email-send{
  height:42px;padding:0 14px;border-radius:14px;border:1px solid var(--border);
  background:var(--surface);color:var(--text);font:inherit;font-size:13px;font-weight:750;cursor:pointer;
}
.share-email-send:disabled{opacity:.55;cursor:default}
.share-email-error{font-size:12px;font-weight:650;color:#c0392b}
.share-email-ok{font-size:12px;font-weight:650;color:var(--travis-green,#19C76B)}
`;

function ensureShareStyles() {
  if (typeof document === "undefined") return;
  if (document.getElementById("travis-share-code-styles")) return;
  const style = document.createElement("style");
  style.id = "travis-share-code-styles";
  style.textContent = SHARE_CODE_STYLES;
  document.head.appendChild(style);
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function randomPin() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function canonicalizeShareCodeLocal(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return SHARE_CODE;
  // Legacy city+year → canonical hash (never display legacy)
  if (s.replace(/-/g, "") === "madr27") return SHARE_CODE;
  if (/^[a-z0-9]{3}-[a-z0-9]{8}$/.test(s)) return s;
  const compact = s.replace(/-/g, "");
  if (compact === "mad9k4x7p2q") return SHARE_CODE;
  if (/^[a-z0-9]+-[a-z0-9]+$/.test(s)) return s;
  if (compact.length === 11) return `${compact.slice(0, 3)}-${compact.slice(3)}`;
  return s;
}

function readShareCodeFromMeta(getTripMeta) {
  try {
    const m = typeof getTripMeta === "function" ? getTripMeta() : null;
    if (m?.shareCode) return canonicalizeShareCodeLocal(m.shareCode);
  } catch { /* ignore */ }
  try {
    // Prefer live TRIP.shareCode when the plan module has it.
    if (typeof window !== "undefined" && window.__TRAVIS_TRIP_SHARE_CODE) {
      return canonicalizeShareCodeLocal(window.__TRAVIS_TRIP_SHARE_CODE);
    }
  } catch { /* ignore */ }
  return SHARE_CODE;
}

function readInviteState() {
  let pinEnabled = false;
  let pin = "";
  try {
    const plan = JSON.parse(localStorage.getItem(PLAN_INVITE_KEY) || "null");
    if (plan && typeof plan === "object") {
      pinEnabled = !!plan.pinEnabled;
      pin = String(plan.pin || "").replace(/\D/g, "").slice(0, 4);
    }
  } catch { /* ignore */ }
  try {
    const demo = JSON.parse(localStorage.getItem(DEMO_V2_KEY) || "null");
    const trip = demo?.trips?.find?.(t => t.id === "rafa-maia-madrid-2027" || t.id === "trip_demo_madrid" || t.id === "madrid-2027") || demo?.trips?.[0];
    if (trip) {
      if (typeof trip.invitePinEnabled === "boolean") pinEnabled = trip.invitePinEnabled;
      if (trip.invitePinPlain) pin = String(trip.invitePinPlain).replace(/\D/g, "").slice(0, 4);
    }
  } catch { /* ignore */ }
  if (pinEnabled && pin.length !== 4) pin = randomPin();
  if (!pinEnabled) pin = pin.length === 4 ? pin : randomPin();
  return { pinEnabled, pin, showQr: false };
}

function writeInviteState(state, shareCode) {
  const payload = {
    pinEnabled: !!state.pinEnabled,
    pin: String(state.pin || "").replace(/\D/g, "").slice(0, 4),
    slug: INVITE_SLUG,
    shareCode: shareCode || SHARE_CODE,
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(PLAN_INVITE_KEY, JSON.stringify(payload));
  } catch { /* ignore */ }
  try {
    const raw = localStorage.getItem(DEMO_V2_KEY);
    if (!raw) return;
    const demo = JSON.parse(raw);
    if (!demo || !Array.isArray(demo.trips)) return;
    demo.trips = demo.trips.map(t => {
      if (t.id && t.id !== "rafa-maia-madrid-2027" && t.id !== "trip_demo_madrid" && t.id !== "madrid-2027" && demo.trips.length > 1) return t;
      return {
        ...t,
        shareCode: shareCode || SHARE_CODE,
        invitePinEnabled: payload.pinEnabled,
        invitePinPlain: payload.pinEnabled ? payload.pin : null,
      };
    });
    localStorage.setItem(DEMO_V2_KEY, JSON.stringify(demo));
  } catch { /* ignore */ }
}

export function inviteUrl(origin = location.origin, shareCode = SHARE_CODE) {
  const base = String(origin || location.origin || "").replace(/\/$/, "");
  const code = canonicalizeShareCodeLocal(shareCode || SHARE_CODE);
  if (typeof window !== "undefined" && window.__TRAVIS_LOCAL_DEMO) return `${base}/demo/madrid`;
  return `${base}/t/${code}`;
}

export function inviteShareText(url, pinEnabled, pin, title = "Rafa & Maia · Madrid") {
  const lines = [
    `Join ${title} on Travis`,
    url,
  ];
  if (pinEnabled && pin) lines.push(`PIN ${pin}`);
  return lines.join("\n");
}

export function qrSvgForUrl(text, { fg = "currentColor", bg = "transparent" } = {}) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = 8;
  const pad = cell * 2;
  const size = n * cell + pad * 2;
  let path = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      const x = pad + c * cell;
      const y = pad + r * cell;
      path += `M${x} ${y}h${cell}v${cell}h-${cell}z`;
    }
  }
  return `<svg class="share-qr-svg" viewBox="0 0 ${size} ${size}" width="100%" height="100%" role="img" aria-label="Invite QR code" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" fill="${esc(bg)}"/><path fill="${esc(fg)}" d="${path}"/></svg>`;
}

export function shareBtnHtml({ id = "homeShareBtn", label = "Share", className = "home-share-pill" } = {}) {
  return `<button type="button" id="${esc(id)}" class="${esc(className)}" aria-label="Share trip">${SHARE_ICON}<span>${esc(label)}</span></button>`;
}

export function pickerInviteBtnHtml() {
  return `<button type="button" id="pickerShareBtn" class="picker-share-btn" aria-label="Invite co-travelers">${SHARE_ICON}<span>Invite</span></button>`;
}

function avatarStackHtml(profiles) {
  const list = (profiles || []).slice(0, 4);
  const extras = Math.max(0, (profiles || []).length - list.length);
  const avatars = list.map((p, i) => {
    const style = `z-index:${10 - i};background:${esc(p.color || "#444")}`;
    const inner = p.avatar
      ? `<img src="${esc(p.avatar)}" alt="">`
      : esc(p.initials || "?");
    return `<span class="share-av" style="${style}" title="${esc(p.label || "")}">${inner}</span>`;
  }).join("");
  const invite = `<span class="share-av share-av-invite" style="z-index:1" title="Invite">+</span>`;
  const more = extras
    ? `<span class="share-av share-av-more" style="z-index:0">+${extras}</span>`
    : "";
  return `<div class="share-avs" aria-hidden="true">${avatars}${invite}${more}</div>`;
}

function sheetHtml(ctx) {
  const {
    coverUrl,
    title,
    meta,
    profiles,
    url,
    shareCode,
    pinEnabled,
    pin,
    showQr,
    copied,
    copiedCode,
  } = ctx;
  const qrBlock = showQr
    ? `<div class="share-qr-wrap" id="shareQrWrap">${qrSvgForUrl(url, { fg: "#04140c", bg: "#ffffff" })}</div>`
    : "";
  const pinRow = pinEnabled
    ? `<div class="share-pin-reveal" id="sharePinReveal">
        <span class="share-pin-code" id="sharePinCode">${esc(pin)}</span>
        <button type="button" class="share-pin-ico" id="sharePinRefresh" aria-label="New PIN">${REFRESH_ICON}</button>
        <button type="button" class="share-pin-ico" id="sharePinCopy" aria-label="Copy PIN">${COPY_ICON}</button>
      </div>`
    : "";
  const displayUrl = String(url || "").replace(/^https?:\/\//, "");

  return `
    <div class="sheet-grab" aria-hidden="true"></div>
    <div class="share-sheet-head">
      <h2 class="share-sheet-title">Share trip</h2>
      <button type="button" class="sheet-close" id="shareCloseBtn" aria-label="Close">${X_ICON}</button>
    </div>
    <div class="share-invite-card${showQr ? " show-qr" : ""}" id="shareInviteCard" style="--share-cover:url('${esc(coverUrl)}')">
      <div class="share-invite-scrim"></div>
      <div class="share-invite-top">
        <span class="share-brand"><img src="/brand/mascot/expressions/idle.svg" width="22" height="22" alt="" /><span>travis</span></span>
      </div>
      <div class="share-invite-body">
        <div class="share-invite-title">${esc(title)}</div>
        <div class="share-invite-meta">${esc(meta)}</div>
        ${avatarStackHtml(profiles)}
      </div>
      ${qrBlock}
    </div>
    <div class="share-code-row">
      <span class="share-code-pill" id="shareCodePill" aria-label="Trip code">${esc(shareCode)}</span>
      <button type="button" class="share-code-copy${copiedCode ? " copied" : ""}" id="shareCopyCodeBtn">${copiedCode ? "Copied!" : "Copy code"}</button>
    </div>
    <p class="share-url" id="shareUrl">${esc(displayUrl)}</p>
    <button type="button" class="share-copy-btn${copied ? " copied" : ""}" id="shareCopyBtn" aria-live="polite">
      ${copied ? "Copied!" : "Copy link"}
    </button>
    <div class="share-quick" role="group" aria-label="Quick share">
      <button type="button" class="share-quick-btn" id="shareNativeBtn">${SHARE_ICON}<span>Share</span></button>
      <button type="button" class="share-quick-btn" id="shareWaBtn">${WA_ICON}<span>WhatsApp</span></button>
      <button type="button" class="share-quick-btn" id="shareSmsBtn">${MSG_ICON}<span>Messages</span></button>
      <button type="button" class="share-quick-btn${showQr ? " active" : ""}" id="shareQrBtn" aria-pressed="${showQr ? "true" : "false"}">${QR_ICON}<span>QR</span></button>
    </div>
    <div class="share-pin-row">
      <span class="share-pin-label">Require PIN</span>
      <button type="button" class="share-switch${pinEnabled ? " on" : ""}" id="sharePinToggle" role="switch" aria-checked="${pinEnabled ? "true" : "false"}" aria-label="Require PIN">
        <span class="share-switch-knob"></span>
      </button>
    </div>
    ${pinRow}
    <form class="share-email-row" id="shareEmailForm" autocomplete="on">
      <label class="share-email-label" for="shareEmailInput">Invite by email</label>
      <div class="share-email-fields">
        <input class="share-email-input" id="shareEmailInput" type="email" name="email" inputmode="email" autocomplete="email" placeholder="friend@email.com" />
        <button type="submit" class="share-email-send" id="shareEmailSend">Send</button>
      </div>
      <div id="shareEmailStatus" class="hidden" role="status"></div>
    </form>
  `;
}

/**
 * @param {object} deps
 * @param {() => object[]} deps.getProfiles
 * @param {() => { title?: string, meta?: string, coverUrl?: string, shareCode?: string }} [deps.getTripMeta]
 * @param {(msg: string, icon?: string) => void} deps.showToast
 * @param {(el: Element, keyframes: object, opts?: object) => any} [deps.anim]
 * @param {object} [deps.M]
 * @param {object} [deps.SPRING]
 */
export function createShareTripController(deps) {
  const { getProfiles, getTripMeta, showToast, anim, M, SPRING } = deps;
  let state = { ...readInviteState(), showQr: false, copied: false, copiedCode: false };
  let closing = false;
  let restorePickerAfterShare = false;
  let copyTimer = 0;
  let copyCodeTimer = 0;
  ensureShareStyles();

  function activeShareCode() {
    return readShareCodeFromMeta(getTripMeta) || SHARE_CODE;
  }

  function tripMeta() {
    const m = typeof getTripMeta === "function" ? getTripMeta() : null;
    return {
      title: m?.title || "Rafa & Maia · Madrid",
      meta: m?.meta || "May 2027 · Madrid",
      coverUrl: m?.coverUrl || "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/92/Gran_V%C3%ADa_%28Madrid%29_1.jpg/960px-Gran_V%C3%ADa_%28Madrid%29_1.jpg",
      shareCode: m?.shareCode || activeShareCode(),
    };
  }

  function ctx() {
    const trip = tripMeta();
    const code = canonicalizeShareCodeLocal(trip.shareCode || SHARE_CODE);
    const displayCode = String(code).toUpperCase();
    return {
      coverUrl: trip.coverUrl,
      title: trip.title,
      meta: trip.meta,
      profiles: getProfiles() || [],
      shareCode: displayCode,
      url: inviteUrl(location.origin, code),
      pinEnabled: state.pinEnabled,
      pin: state.pin,
      showQr: state.showQr,
      copied: state.copied,
      copiedCode: state.copiedCode,
    };
  }

  function persist() {
    writeInviteState(state, activeShareCode());
  }

  function render() {
    const sheet = document.getElementById("shareSheet");
    if (!sheet) return;
    ensureShareStyles();
    sheet.innerHTML = sheetHtml(ctx());
    wireSheet(sheet);
  }

  function copyWithExecCommand(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.setAttribute("aria-hidden", "true");
    // iOS Safari ignores execCommand unless the field is in the document,
    // focused, and at least 16px so it does not zoom the page.
    ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;outline:none;box-shadow:none;background:transparent;font-size:16px;opacity:0;";
    document.body.appendChild(ta);
    const selection = document.getSelection();
    const prev = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
    const prevFocus = document.activeElement;
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, ta.value.length); } catch { /* older browsers */ }
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    if (prev && selection) {
      try {
        selection.removeAllRanges();
        selection.addRange(prev);
      } catch { /* ignore */ }
    }
    if (prevFocus && prevFocus !== ta && typeof prevFocus.focus === "function") {
      try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
    return ok;
  }

  async function copyText(text, okMsg) {
    // Run the textarea fallback while the tap gesture is still active.
    // navigator.clipboard.writeText rejects on iOS Safari outside a secure
    // context or when the permission prompt is dismissed, and that await
    // expires the user gesture execCommand needs.
    let ok = copyWithExecCommand(text);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch { /* keep the execCommand result */ }
    if (!ok) {
      showToast("Copy failed");
      return false;
    }
    if (okMsg) showToast(okMsg, "check");
    return true;
  }

  function invitePayload() {
    const c = ctx();
    return {
      url: c.url,
      code: c.shareCode,
      text: inviteShareText(c.url, state.pinEnabled, state.pin, tripMeta().title),
    };
  }

  async function copyInvite() {
    const { url, text } = invitePayload();
    const ok = await copyText(state.pinEnabled ? text : url, "Copied!");
    if (!ok) return;
    state.copied = true;
    render();
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      state.copied = false;
      const btn = document.getElementById("shareCopyBtn");
      if (btn) {
        btn.classList.remove("copied");
        btn.textContent = "Copy link";
      }
    }, 1600);
  }

  async function copyCode() {
    const { code } = invitePayload();
    // Copy uppercase display form for the pill; URL stays lowercase canonical.
    const ok = await copyText(String(code).toUpperCase(), "Copied!");
    if (!ok) return;
    state.copiedCode = true;
    render();
    clearTimeout(copyCodeTimer);
    copyCodeTimer = setTimeout(() => {
      state.copiedCode = false;
      const btn = document.getElementById("shareCopyCodeBtn");
      if (btn) {
        btn.classList.remove("copied");
        btn.textContent = "Copy code";
      }
    }, 1600);
  }

  async function nativeShare() {
    const { url, text } = invitePayload();
    const title = tripMeta().title;
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (e) {
        if (e?.name === "AbortError") return;
      }
    }
    await copyInvite();
  }

  function openWhatsApp() {
    const { text } = invitePayload();
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  function openSms() {
    const { text } = invitePayload();
    const body = encodeURIComponent(text);
    // iOS prefers sms:&body= ; Android often sms:?&body=
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const href = isIOS ? `sms:&body=${body}` : `sms:?&body=${body}`;
    location.href = href;
  }

  async function sendEmailInvite(e) {
    e?.preventDefault?.();
    const input = document.getElementById("shareEmailInput");
    const btn = document.getElementById("shareEmailSend");
    const status = document.getElementById("shareEmailStatus");
    const email = String(input?.value || "").trim();
    if (!email) {
      if (status) {
        status.className = "share-email-error";
        status.textContent = "Enter an email address";
        status.classList.remove("hidden");
      }
      return;
    }
    const code = activeShareCode();
    if (btn) btn.disabled = true;
    if (status) {
      status.className = "share-email-ok";
      status.textContent = "Sending…";
      status.classList.remove("hidden");
    }
    try {
      const res = await fetch(`/api/trips/${encodeURIComponent(code)}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Could not send invite");
      }
      if (input) input.value = "";
      if (status) {
        status.className = "share-email-ok";
        status.textContent = "Invite sent";
      }
      showToast("Invite sent", "check");
    } catch (err) {
      if (status) {
        status.className = "share-email-error";
        status.textContent = err?.message || "Could not send invite";
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function wireSheet(sheet) {
    sheet.querySelector("#shareCloseBtn")?.addEventListener("click", closeShareTrip);
    sheet.querySelector("#shareCopyBtn")?.addEventListener("click", () => { void copyInvite(); });
    sheet.querySelector("#shareCopyCodeBtn")?.addEventListener("click", () => { void copyCode(); });
    sheet.querySelector("#shareNativeBtn")?.addEventListener("click", () => { void nativeShare(); });
    sheet.querySelector("#shareWaBtn")?.addEventListener("click", openWhatsApp);
    sheet.querySelector("#shareSmsBtn")?.addEventListener("click", openSms);
    sheet.querySelector("#shareQrBtn")?.addEventListener("click", () => {
      state.showQr = !state.showQr;
      render();
    });
    sheet.querySelector("#sharePinToggle")?.addEventListener("click", () => {
      state.pinEnabled = !state.pinEnabled;
      if (state.pinEnabled && String(state.pin).length !== 4) state.pin = randomPin();
      persist();
      render();
    });
    sheet.querySelector("#sharePinRefresh")?.addEventListener("click", () => {
      state.pin = randomPin();
      persist();
      render();
    });
    sheet.querySelector("#sharePinCopy")?.addEventListener("click", () => {
      void copyText(state.pin, "PIN copied");
    });
    sheet.querySelector("#shareEmailForm")?.addEventListener("submit", (ev) => {
      void sendEmailInvite(ev);
    });
  }

  function showShareTrip() {
    const bd = document.getElementById("shareBackdrop");
    const sheet = document.getElementById("shareSheet");
    if (!bd || !sheet) return;
    state = { ...readInviteState(), showQr: state.showQr, copied: false, copiedCode: false };
    render();
    bd.classList.remove("hidden");
    bd.setAttribute("aria-hidden", "false");
    sheet.scrollTop = 0;
    const picker = document.getElementById("pickerOverlay");
    restorePickerAfterShare = Boolean(picker && !picker.classList.contains("hidden"));
    if (restorePickerAfterShare) {
      picker.classList.add("hidden");
      picker.setAttribute("aria-hidden", "true");
    }
    if (M && anim) {
      anim(bd, { backgroundColor: ["rgba(0,0,0,0)", "rgba(0,0,0,0.45)"] }, { duration: 0.25 });
      if (window.innerWidth < 640) anim(sheet, { y: ["100%", "0%"] }, { type: "spring", stiffness: 380, damping: 38 });
      else anim(sheet, { opacity: [0, 1], scale: [0.96, 1], y: [12, 0] }, SPRING || { type: "spring", stiffness: 420, damping: 36 });
    }
  }

  function closeShareTrip() {
    const bd = document.getElementById("shareBackdrop");
    if (!bd || bd.classList.contains("hidden") || closing) return;
    const sheet = document.getElementById("shareSheet");
    const done = () => {
      closing = false;
      bd.classList.add("hidden");
      bd.setAttribute("aria-hidden", "true");
      if (sheet) {
        sheet.style.transform = "";
        sheet.style.opacity = "";
      }
      state.showQr = false;
      state.copied = false;
      state.copiedCode = false;
      if (restorePickerAfterShare) {
        const picker = document.getElementById("pickerOverlay");
        if (picker) {
          picker.classList.remove("hidden");
          picker.removeAttribute("aria-hidden");
        }
        restorePickerAfterShare = false;
        document.getElementById("pickerShareBtn")?.focus({ preventScroll: true });
      }
    };
    if (!M || !anim) return done();
    closing = true;
    anim(bd, { backgroundColor: "rgba(0,0,0,0)" }, { duration: 0.22 });
    const a = window.innerWidth < 640
      ? anim(sheet, { y: "100%" }, { duration: 0.24, ease: [0.4, 0, 1, 1] })
      : anim(sheet, { opacity: 0, scale: 0.97 }, { duration: 0.18 });
    if (a?.finished) a.finished.then(done).catch(done);
    else done();
  }

  function isOpen() {
    const bd = document.getElementById("shareBackdrop");
    return !!(bd && !bd.classList.contains("hidden"));
  }

  function enableDrag() {
    const sheet = document.getElementById("shareSheet");
    const bd = document.getElementById("shareBackdrop");
    if (!sheet || !bd) return;
    let startY = null, dy = 0, lastY = 0, lastT = 0, vy = 0;
    const setY = y => {
      sheet.style.transform = y ? `translateY(${y}px)` : "";
      const p = Math.min(1, Math.max(0, y / Math.max(280, sheet.offsetHeight)));
      bd.style.backgroundColor = `rgba(0,0,0,${(0.45 * (1 - p)).toFixed(3)})`;
    };
    sheet.addEventListener("touchstart", e => {
      if (window.innerWidth >= 640 || closing) return;
      const onGrab = e.target.closest(".sheet-grab, .share-sheet-head");
      if (sheet.scrollTop > 0 && !onGrab) { startY = null; return; }
      startY = e.touches[0].clientY;
      lastY = startY; lastT = e.timeStamp; vy = 0; dy = 0;
    }, { passive: true });
    sheet.addEventListener("touchmove", e => {
      if (startY == null) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      const t = e.timeStamp;
      vy = (e.touches[0].clientY - lastY) / Math.max(1, t - lastT);
      lastY = e.touches[0].clientY; lastT = t;
      setY(dy);
      if (dy > 8 && e.cancelable) e.preventDefault();
    }, { passive: false });
    sheet.addEventListener("touchend", () => {
      if (startY == null) return;
      startY = null;
      if (dy > 110 || vy > 0.65) closeShareTrip();
      else {
        setY(0);
        bd.style.backgroundColor = "";
      }
      dy = 0;
    });
  }

  return {
    open: showShareTrip,
    close: closeShareTrip,
    isOpen,
    enableDrag,
    shareBtnHtml,
    pickerInviteBtnHtml,
    SHARE_ICON,
    SHARE_CODE,
  };
}
