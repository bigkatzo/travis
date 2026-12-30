import type { TripProfile } from "@/lib/ai/trip-profile";

export type FlightType = "round_trip" | "one_way" | "multi_city" | "open_jaw";

export type FlightLeg = {
  origin?: string;
  destination?: string;
  date?: string;
};

/** Detect flight type from one user message. Returns null when nothing is said. */
export function detectFlightType(text: string): FlightType | null {
  const t = String(text || "").toLowerCase();
  if (!t.trim()) return null;
  if (/\b(multi[- ]?city|multiple cities|several cities|city hopping|hop(?:ping)? (?:between|to) cities)\b/.test(t)) {
    return "multi_city";
  }
  if (/\b(open[- ]jaw|fly into .+ (?:and|but) (?:fly |leave )?out of|return from a different)\b/.test(t)) {
    return "open_jaw";
  }
  if (/\b(one[- ]way|oneway|single ticket|no return|not coming back|without (?:a )?return|only (?:the )?(?:outbound|going))\b/.test(t)) {
    return "one_way";
  }
  if (/\b(round[- ]?trip|return flight|fly back|coming back|both ways)\b/.test(t)) {
    return "round_trip";
  }
  return null;
}

/** "A to B to C" style legs, best effort. */
export function extractFlightLegs(text: string): FlightLeg[] {
  const t = String(text || "");
  const m = t.match(
    /\b([A-ZÀ-Þ][\wÀ-ÿ.'-]*(?:\s+[A-ZÀ-Þ][\wÀ-ÿ.'-]*)?)\s+(?:to|→|->)\s+([A-ZÀ-Þ][\wÀ-ÿ.'-]*(?:\s+[A-ZÀ-Þ][\wÀ-ÿ.'-]*)?)\s+(?:to|→|->)\s+([A-ZÀ-Þ][\wÀ-ÿ.'-]*(?:\s+[A-ZÀ-Þ][\wÀ-ÿ.'-]*)?)(?:\s+(?:to|→|->)\s+([A-ZÀ-Þ][\wÀ-ÿ.'-]*(?:\s+[A-ZÀ-Þ][\wÀ-ÿ.'-]*)?))?/,
  );
  if (!m) return [];
  const stops = [m[1], m[2], m[3], m[4]].filter(Boolean).map((s) => String(s).trim());
  const legs: FlightLeg[] = [];
  for (let i = 0; i < stops.length - 1; i += 1) {
    legs.push({ origin: stops[i], destination: stops[i + 1] });
  }
  return legs;
}

export function nextFlightIntent(
  prior: TripProfile,
  messages: Array<{ role: string; content: string }>,
): { flightType?: FlightType; flightLegs?: FlightLeg[] } {
  let flightType = prior.flightType;
  let flightLegs = prior.flightLegs;
  for (const m of messages) {
    if (m.role !== "user") continue;
    const detected = detectFlightType(m.content);
    if (detected) flightType = detected;
    if (flightType === "multi_city" || flightType === "open_jaw") {
      const legs = extractFlightLegs(m.content);
      if (legs.length >= 2) flightLegs = legs;
    }
  }
  return { flightType, flightLegs };
}

export function isOneWay(profile: { flightType?: string } | null | undefined): boolean {
  return profile?.flightType === "one_way";
}
