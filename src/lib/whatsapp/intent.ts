/**
 * Thin WhatsApp intent router (not a full intake clone).
 * Core actions: trip link, votes link, expense log, quick trip Q&A.
 * Zero long em dashes.
 */

import { parseWhatsAppExpense, type ParsedWhatsAppExpense } from "@/lib/whatsapp/parse-expense";
import { extractTripSlugFromText, type ExtractedTripLink } from "@/lib/whatsapp/trip-link";

export type WhatsAppIntent =
  | { kind: "bind_trip"; link: ExtractedTripLink }
  | { kind: "drop_trip_link" }
  | { kind: "drop_votes_link" }
  | { kind: "log_expense"; expense: ParsedWhatsAppExpense }
  | { kind: "trip_question"; question: string }
  | { kind: "help" }
  | { kind: "unknown"; text: string };

const VOTES_RE =
  /\b(votes?|voting|poll|who(?:'s| is) (?:winning|leading)|leading pick)\b/i;
const TRIP_LINK_RE =
  /\b(trip link|share (?:the )?trip|drop (?:the )?(?:link|invite)|invite link|\/t\b)\b/i;
const HELP_RE = /^(help|hi|hey|hello|travis\??|what can you do)\b/i;

/**
 * Classify a WhatsApp message into a core thin-member intent.
 * Bind-trip wins when a slug/URL is present so chats can link themselves.
 */
export function classifyWhatsAppIntent(text: string): WhatsAppIntent {
  const raw = String(text || "").trim();
  if (!raw) return { kind: "unknown", text: "" };

  const link = extractTripSlugFromText(raw);
  if (link) {
    // Bare "here's the trip" + link → bind. Pure link paste also binds.
    return { kind: "bind_trip", link };
  }

  const expense = parseWhatsAppExpense(raw);
  if (expense) return { kind: "log_expense", expense };

  if (VOTES_RE.test(raw)) return { kind: "drop_votes_link" };
  if (TRIP_LINK_RE.test(raw)) return { kind: "drop_trip_link" };
  if (HELP_RE.test(raw)) return { kind: "help" };

  // Question-ish or anything else about the trip → quick Q&A.
  if (
    /\?$/.test(raw) ||
    /^(who|what|when|where|how|is|are|did|does|can|should|which)\b/i.test(raw) ||
    /\b(destination|dates?|budget|tab|balance|plan|itinerary|stay|flight|crew|captain)\b/i.test(
      raw,
    )
  ) {
    return { kind: "trip_question", question: raw };
  }

  return { kind: "unknown", text: raw };
}
