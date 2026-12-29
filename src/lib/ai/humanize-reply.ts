/**
 * Humanize Travis chat replies: typographic cleanup + AI-ism strip + short bubbles.
 * Uses humanize-ai-lib for unicode/quote/dash hygiene, then Travis-specific voice polish.
 * https://www.npmjs.com/package/humanize-ai-lib
 */

import { humanizeString } from "humanize-ai-lib";
import { stripEmDashes } from "@/lib/ai/text-sanitize";
import { enforceFirstPersonVoice } from "@/lib/ai/intake-closer";

const ROBOTIC_OPENERS =
  /^(Got it|Understood|Noted|Sounds great|Great choice|Absolutely|Certainly|Of course|Sure thing|Perfect|Awesome|Fantastic|Amazing|Wonderful|Excellent|Alright|Okay|OK)[,:!.]?\s+/i;

const AI_FILLER_PHRASES: RegExp[] = [
  /\bimmediately brings\b[^.?!]*[.?!]?\s*/gi,
  /\bis an incredible experience\b[^.?!]*[.?!]?\s*/gi,
  /\bsounds like an amazing trip\b[^.?!]*[.?!]?\s*/gi,
  /\boffers something for everyone\b[^.?!]*[.?!]?\s*/gi,
  /\bwhether you're looking for\b[^.?!]*[.?!]?\s*/gi,
  /\bas an AI\b[^.?!]*[.?!]?\s*/gi,
  /\bI hope that helps\b[^.?!]*[.?!]?\s*/gi,
  /\bfeel free to (?:ask|reach out)\b[^.?!]*[.?!]?\s*/gi,
  /\blet me know if you (?:have|need|want)\b[^.?!]*[.?!]?\s*/gi,
];

const MAX_SENTENCES = 2;
const MAX_CHARS = 220;

/** Split into short friend-texting bubbles (1–3). */
export function splitIntoChatBubbles(
  text: string,
  opts?: { maxBubbles?: number; maxChars?: number },
): string[] {
  const maxBubbles = opts?.maxBubbles ?? 3;
  const maxChars = opts?.maxChars ?? 140;
  const cleaned = String(text || "").trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1 && cleaned.length <= maxChars) {
    return [cleaned];
  }

  const bubbles: string[] = [];
  let buf = "";
  for (const sentence of sentences) {
    const next = buf ? `${buf} ${sentence}` : sentence;
    if (buf && next.length > maxChars) {
      bubbles.push(buf.trim());
      buf = sentence;
    } else {
      buf = next;
    }
    if (bubbles.length >= maxBubbles - 1) {
      const rest = [buf, ...sentences.slice(sentences.indexOf(sentence) + 1)]
        .filter(Boolean)
        .join(" ");
      bubbles.push(rest.trim());
      buf = "";
      break;
    }
  }
  if (buf.trim()) bubbles.push(buf.trim());

  return bubbles
    .map((b) => b.trim())
    .filter(Boolean)
    .slice(0, maxBubbles);
}

/** Typing delay schedule for paced bubble reveal (friend-text cadence). */
export function computeBubbleDelays(bubbles: string[]): number[] {
  return bubbles.map((text, i) => {
    if (i === 0) return 0;
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    return Math.min(900, Math.max(280, 180 + words * 42));
  });
}

function capSentences(text: string, max = MAX_SENTENCES): string {
  const parts = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= max) return text.trim();
  return parts.slice(0, max).join(" ").trim();
}

function stripAiFillers(text: string): string {
  let out = text.replace(ROBOTIC_OPENERS, "");
  for (const re of AI_FILLER_PHRASES) {
    out = out.replace(re, "");
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

/**
 * Full humanize pass for a Travis assistant reply.
 * Returns a single joined string (bubbles joined with \n\n for optional UI split).
 */
export function humanizeTravisReply(raw: string): string {
  const typed = humanizeString(String(raw || ""), {
    transformHidden: true,
    transformTrailingWhitespace: true,
    transformNbs: true,
    // We prefer comma over hyphen for dashes; stripEmDashes handles that after.
    transformDashes: true,
    transformQuotes: true,
    transformOther: true,
    keyboardOnly: false,
  }).text;

  let out = stripEmDashes(typed);
  out = enforceFirstPersonVoice(out);
  out = stripAiFillers(out);
  out = capSentences(out, MAX_SENTENCES);

  if (out.length > MAX_CHARS) {
    const cut = out.slice(0, MAX_CHARS);
    const lastStop = Math.max(
      cut.lastIndexOf("."),
      cut.lastIndexOf("?"),
      cut.lastIndexOf("!"),
    );
    out = (lastStop > 40 ? cut.slice(0, lastStop + 1) : cut).trim();
  }

  // Prefer space-separated sentences over wall-of-text; keep as one bubble string.
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

/** Humanize then optionally split for multi-bubble render. */
export function humanizeTravisBubbles(raw: string): string[] {
  const text = humanizeTravisReply(raw);
  return splitIntoChatBubbles(text);
}
