/**
 * Humanize Travis chat replies: typographic cleanup + AI-ism strip + short bubbles.
 * Uses humanize-ai-lib for unicode/quote/dash hygiene, then Travis-specific voice polish.
 * https://www.npmjs.com/package/humanize-ai-lib
 */

import { humanizeString } from "humanize-ai-lib";
import { stripEmDashes } from "@/lib/ai/text-sanitize";
export function enforceFirstPersonVoice(text: string): string {
  return text
    .replace(/\bTravis will\b/gi, "I'll")
    .replace(/\bTravis can\b/gi, "I can")
    .replace(/\bTravis is going to\b/gi, "I'm going to")
    .replace(/\bTravis is\b/gi, "I'm")
    .replace(/\bLet Travis\b/gi, "Let me")
    .replace(/\bAsk Travis\b/gi, "Ask me");
}

const ROBOTIC_OPENERS =
  /^(Got it|Got that|Understood|Noted|Sounds great|Great choice|Great|Absolutely|Certainly|Of course|Sure thing|Perfect|Awesome|Fantastic|Amazing|Wonderful|Excellent|Alright|Okay|OK|Captain)[,:!.]?\s+/i;

/** Filler to drop anywhere in the reply (not only openers). */
const INLINE_FILLERS: RegExp[] = [
  /\bI hear you loud and clear[,:!]?\s*/gi,
  /\bGot that[,:!.]?\s*/gi,
  /\bGot it[,:!.]?\s*/gi,
  /\bUnderstood(?:\s+Captain)?[,:!.]?\s*/gi,
  /\bCaptain!\s*/gi,
];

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
/** AHA / build-offer replies need a little more room for take + offer. */
const AHA_MAX_SENTENCES = 3;
const AHA_MAX_CHARS = 340;

const AHA_OFFER =
  /\b(?:want me to build|shall i build|should i build|i can (?:definitely )?build|want me to lock|let'?s dive in)\b/i;

function looksLikeAhaReply(text: string): boolean {
  return AHA_OFFER.test(text) || /\bi know what you need\b/i.test(text);
}

function sentenceParts(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Cap sentence count but prefer keeping a trailing follow-up question
 * (or AHA offer) when trimming would drop it.
 */
function capSentences(text: string, max: number): string {
  const parts = sentenceParts(text);
  if (parts.length <= max) return text.trim();

  const followUp =
    [...parts].reverse().find((s) => /\?$/.test(s) || AHA_OFFER.test(s)) ||
    null;
  const body = parts.filter((s) => s !== followUp);
  const keptBody = body.slice(0, Math.max(1, followUp ? max - 1 : max));
  if (followUp) return [...keptBody, followUp].join(" ").trim();
  return keptBody.join(" ").trim();
}

function recapitalize(text: string): string {
  const t = text.trim();
  if (!t) return t;
  // Lowercase letter after strip means the opener ate the capital.
  return t.replace(/^[a-z]/, (ch) => ch.toUpperCase());
}

function stripAiFillers(text: string): string {
  const apology = /^(?:(?:my|our) (?:sincere )?apologies|apologies|(?:i'm |i am )?(?:so |very )?sorry(?: about that| for (?:that|the confusion|asking))?|sorry about that)(?:[,.!]+|\s*[,])\s*/i;
  if (apology.test(text.trim())) {
    const rest = text.trim().replace(apology, "").trim();
    if (rest) text = rest;
  }
  let out = text.replace(ROBOTIC_OPENERS, "");
  for (const re of INLINE_FILLERS) {
    out = out.replace(re, "");
  }
  for (const re of AI_FILLER_PHRASES) {
    out = out.replace(re, "");
  }
  return recapitalize(out.replace(/\s{2,}/g, " ").trim());
}

function trimToCharBudget(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const parts = sentenceParts(text);
  if (parts.length === 0) return text.slice(0, maxChars).trim();

  // Prefer keeping a trailing question / AHA offer inside the budget.
  const followUp = [...parts]
    .reverse()
    .find((s) => /\?$/.test(s) || AHA_OFFER.test(s));
  const body = parts.filter((s) => s !== followUp);
  if (followUp) {
    const room = maxChars - followUp.length - 1;
    if (room > 40) {
      let head = "";
      for (const s of body) {
        const next = head ? `${head} ${s}` : s;
        if (next.length > room) break;
        head = next;
      }
      if (head) return `${head} ${followUp}`.trim();
      return followUp;
    }
  }

  const cut = text.slice(0, maxChars);
  const lastStop = Math.max(
    cut.lastIndexOf("."),
    cut.lastIndexOf("?"),
    cut.lastIndexOf("!"),
  );
  return (lastStop > 40 ? cut.slice(0, lastStop + 1) : cut).trim();
}

/** Split into short friend-texting bubbles (1–3). */
export function splitIntoChatBubbles(
  text: string,
  opts?: { maxBubbles?: number; maxChars?: number },
): string[] {
  const maxBubbles = opts?.maxBubbles ?? 3;
  const maxChars = opts?.maxChars ?? 140;
  const cleaned = String(text || "").trim();
  if (!cleaned) return [];

  const sentences = sentenceParts(cleaned);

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

  const aha = looksLikeAhaReply(out);
  const maxSentences = aha ? AHA_MAX_SENTENCES : MAX_SENTENCES;
  const maxChars = aha ? AHA_MAX_CHARS : MAX_CHARS;

  out = capSentences(out, maxSentences);
  out = trimToCharBudget(out, maxChars);
  out = recapitalize(out);

  // Prefer space-separated sentences over wall-of-text; keep as one bubble string.
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

/** Humanize then optionally split for multi-bubble render. */
export function humanizeTravisBubbles(raw: string): string[] {
  const text = humanizeTravisReply(raw);
  return splitIntoChatBubbles(text);
}
