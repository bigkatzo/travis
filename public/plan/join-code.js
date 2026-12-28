/**
 * Join-with-code modal for /plan.
 * Opened after the trip switcher closes so sheets never nest.
 */
import { parseTripJoinInput } from "/plan/share-code.js";
import {
  dismissOverlayViaHistory,
  isApplyingHistory,
  noteOverlayClosed,
  pushOverlayHistory,
} from "/plan/nav-history.js";

const CLOSE_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

function els() {
  return {
    bd: document.getElementById("joinCodeBackdrop"),
    sheet: document.getElementById("joinCodeSheet"),
    input: document.getElementById("joinCodeInput"),
    error: document.getElementById("joinCodeError"),
    hint: document.getElementById("joinCodeHint"),
    closeBtn: document.getElementById("joinCodeClose"),
    pasteBtn: document.getElementById("joinCodePaste"),
    submitBtn: document.getElementById("joinCodeSubmit"),
  };
}

let hintTimer = 0;

function clearHint() {
  const { hint } = els();
  if (hintTimer) {
    window.clearTimeout(hintTimer);
    hintTimer = 0;
  }
  if (!hint) return;
  hint.textContent = "";
  hint.classList.add("hidden");
}

function setError(msg) {
  const { error } = els();
  clearHint();
  if (!error) return;
  if (!msg) {
    error.textContent = "";
    error.classList.add("hidden");
    return;
  }
  error.textContent = msg;
  error.classList.remove("hidden");
}

function setHint(msg) {
  const { hint, error } = els();
  if (error) {
    error.textContent = "";
    error.classList.add("hidden");
  }
  clearHint();
  if (!hint || !msg) return;
  hint.textContent = msg;
  hint.classList.remove("hidden");
  hintTimer = window.setTimeout(() => {
    clearHint();
  }, 2400);
}

function submit() {
  const { input } = els();
  const raw = input?.value || "";
  const parsed = parseTripJoinInput(raw);
  if (!parsed) {
    setError(
      String(raw).trim()
        ? "Paste a code like mad-9k4x7p2q or a travis.run/t/… link"
        : "Paste a code or link",
    );
    input?.focus();
    return;
  }
  setError("");
  window.location.href = parsed.href;
}

async function pasteFromClipboard() {
  const { input } = els();
  setHint("");
  try {
    if (!navigator.clipboard?.readText) {
      throw new Error("clipboard unavailable");
    }
    const text = (await navigator.clipboard.readText()).trim();
    if (input) {
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    }
    setError("");
  } catch {
    input?.focus();
    setHint("Clipboard unavailable — paste with your keyboard");
  }
}

let bound = false;
let closing = false;

function bindOnce() {
  if (bound) return;
  bound = true;
  const { bd, closeBtn, pasteBtn, submitBtn, input } = els();
  closeBtn?.addEventListener("click", () => close());
  pasteBtn?.addEventListener("click", () => {
    void pasteFromClipboard();
  });
  submitBtn?.addEventListener("click", () => submit());
  bd?.addEventListener("click", (e) => {
    if (e.target === bd) close();
  });
  input?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  });
  input?.addEventListener("input", () => setError(""));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!isOpen()) return;
    e.preventDefault();
    close();
  });
}

export function isJoinCodeOpen() {
  return isOpen();
}

function isOpen() {
  const { bd } = els();
  return !!(bd && !bd.classList.contains("hidden"));
}

export function openJoinCodeModal() {
  bindOnce();
  const { bd, sheet, input, closeBtn } = els();
  if (!bd || !sheet || closing) return;
  const wasHidden = bd.classList.contains("hidden");
  setError("");
  if (input) input.value = "";
  if (closeBtn && !closeBtn.innerHTML.trim()) closeBtn.innerHTML = CLOSE_SVG;
  bd.classList.remove("hidden");
  bd.setAttribute("aria-hidden", "false");
  if (wasHidden && !isApplyingHistory()) {
    pushOverlayHistory("join-code");
  }
  const M = window.Motion;
  const anim = M?.animate;
  if (M && anim) {
    anim(bd, { backgroundColor: ["rgba(0,0,0,0)", "rgba(0,0,0,0.4)"] }, { duration: 0.18 });
    anim(sheet, { opacity: [0, 1], y: [12, 0] }, { duration: 0.2, ease: [0.22, 1, 0.36, 1] });
  }
  window.setTimeout(() => input?.focus(), 40);
}

export function closeJoinCodeModal() {
  close();
}

function close(opts = {}) {
  const { bd, sheet, input } = els();
  if (!bd || bd.classList.contains("hidden") || closing) return;
  if (!opts.fromPopstate && !isApplyingHistory()) {
    if (dismissOverlayViaHistory("join-code")) return;
  }
  noteOverlayClosed("join-code");
  const done = () => {
    closing = false;
    bd.classList.add("hidden");
    bd.setAttribute("aria-hidden", "true");
    if (sheet) {
      sheet.style.transform = "";
      sheet.style.opacity = "";
    }
    if (input) input.blur();
    setError("");
  };
  const M = window.Motion;
  const anim = M?.animate;
  if (!M || !anim) return done();
  closing = true;
  anim(bd, { backgroundColor: "rgba(0,0,0,0)" }, { duration: 0.16 });
  const a = anim(sheet, { opacity: 0, y: 8 }, { duration: 0.14 });
  if (a?.finished) a.finished.then(done).catch(done);
  else done();
}
