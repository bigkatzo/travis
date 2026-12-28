/**
 * Shared text hygiene for Travis replies and cards.
 * Zero long em dashes.
 */

/**
 * Replace em/en dashes with ", " (never a bare hyphen jammed between words).
 * "call—you're" -> "call, you're"; "crew—walkable" -> "crew, walkable".
 */
export function stripEmDashes(text: string): string {
  return String(text || "")
    .replace(/\s*[\u2014\u2013]\s*/g, ", ")
    .replace(/,\s*,+/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();
}
