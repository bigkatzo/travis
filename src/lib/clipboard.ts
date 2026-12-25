/**
 * Clipboard helper with iOS Safari fallback (execCommand while the gesture is live).
 */

function copyWithExecCommand(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.setAttribute("aria-hidden", "true");
  ta.style.cssText =
    "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;outline:none;box-shadow:none;background:transparent;font-size:16px;opacity:0;";
  document.body.appendChild(ta);
  const selection = document.getSelection();
  const prev = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
  const prevFocus = document.activeElement as HTMLElement | null;
  ta.focus();
  ta.select();
  try {
    ta.setSelectionRange(0, ta.value.length);
  } catch {
    /* older browsers */
  }
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  if (prev && selection) {
    try {
      selection.removeAllRanges();
      selection.addRange(prev);
    } catch {
      /* ignore */
    }
  }
  if (prevFocus && prevFocus !== ta && typeof prevFocus.focus === "function") {
    try {
      prevFocus.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  }
  return ok;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  let ok = copyWithExecCommand(text);
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    /* keep execCommand result */
  }
  return ok;
}
