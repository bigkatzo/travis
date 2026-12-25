/**
 * Join-with-code modal for /plan.
 * Opened after the trip switcher closes so sheets never nest.
 */
import { parseTripJoinInput } from "/plan/share-code.js";

const CLOSE_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

function els() {
  return {
    bd: document.getElementById("joinCodeBackdrop"),
    sheet: document.getElementById("joinCodeSheet"),
    input: document.getElementById("joinCodeInput"),
    error: document.getElementById("joinCodeError"),
    closeBtn: document.getElementById("joinCodeClose"),
    submitBtn: document.getElementById("joinCodeSubmit"),
  };
}

function setError(msg) {
  const { error } = els();
  if (!error) return;
  if (!msg) {
    error.textContent = "";
    error.classList.add("hidden");
    return;
  }
  error.textContent = msg;
  error.classList.remove("hidden");
}

function submit() {
  const { input } = els();
  const raw = input?.value || "";
  const parsed = parseTripJoinInput(raw);
  if (!parsed) {
    setError(
      String(raw).trim()
        ? "Paste a code like mad-9k4x7p2q or a travis.run/t/… link"
        : "Paste a code or travis.run/t/… link",
    );
    input?.focus();
    return;
  }
  setError("");
  window.location.href = parsed.href;
}

let bound = false;
let closing = false;

function bindOnce() {
  if (bound) return;
  bound = true;
  const { bd, closeBtn, submitBtn, input } = els();
  closeBtn?.addEventListener("click", () => close());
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
  setError("");
  if (input) input.value = "";
  if (closeBtn && !closeBtn.innerHTML.trim()) closeBtn.innerHTML = CLOSE_SVG;
  bd.classList.remove("hidden");
  bd.setAttribute("aria-hidden", "false");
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

function close() {
  const { bd, sheet, input } = els();
  if (!bd || bd.classList.contains("hidden") || closing) return;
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
