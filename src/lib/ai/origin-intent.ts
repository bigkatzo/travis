/** Remove phrases that describe where the trip happens rather than where travelers depart. */
const DESTINATION_PHRASE =
  /\b(?:(?:work(?:ing|s)?|live|living)\s+(?:remotely\s+)?from|remote(?:ly)?\s+work(?:ing)?\s+from|(?:day|weekend|side)[ -]?trips?\s+from|excursions?\s+from)\b/gi;

export function withoutDestinationFromPhrases(text: string): string {
  return text.replace(DESTINATION_PHRASE, "in");
}

const norm = (s: unknown): string =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .split(",")[0]!.trim().toLowerCase().replace(/\s+/g, " ");

export function sameCityName(a: unknown, b: unknown): boolean {
  const x = norm(a);
  return Boolean(x && x === norm(b));
}

type Place = {
  raw?: string;
  label?: string;
  countryCode?: string | null;
  duffel?: { iataCode?: string | null } | null;
};

export function sameFlightPlace(a: Place | null | undefined, b: Place | null | undefined): boolean {
  if (!a || !b) return false;
  const x = a.duffel?.iataCode;
  const y = b.duffel?.iataCode;
  if (x && y) return x.toUpperCase() === y.toUpperCase();
  if (a.countryCode && b.countryCode && a.countryCode !== b.countryCode) return false;
  return sameCityName(a.raw || a.label, b.raw || b.label);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Did the traveler explicitly choose this city as their departure? */
export function statedDeparture(messages: { role: string; content: string }[], city: string): boolean {
  const name = norm(city);
  if (!name) return false;
  const c = escapeRe(name);
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role !== "user") continue;
    const text = withoutDestinationFromPhrases(m.content || "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (new RegExp("(?:\\bfrom|\\bleaving|\\bdeparting|\\bdeparture(?: city)?(?: is|:)?|\\borigin(?: is|:)?|\\bdesde|\\bsalimos de|\\bsalgo de)\\s+" + c + "(?![a-z0-9])").test(text)) return true;
    if (new RegExp("(?:^|\\n)\\s*" + c + "\\s*(?:to|→|->)\\s+").test(text)) return true;
    const previous = messages.slice(0, i).reverse().find((p) => p.role === "assistant")?.content || "";
    if (/where .*?(?:fly|flying|leav|depart|coming|from)|flying (?:out )?of|departure city|fly(?:ing)? from/i.test(previous)) {
      if (norm(text.replace(/[.!?]+$/, "")) === name) return true;
      if (previous.toLowerCase().includes(name) && /^(?:yes|yeah|yep|yup|sure|correct|right|exactly|ok(?:ay)?|si|sí)\b/i.test(text.trim())) return true;
    }
  }
  return false;
}

type OriginProfile = {
  origin?: string;
  origins?: string[];
  destination?: string;
  destinations?: string[];
  flightType?: string;
  cityStops?: { city?: string }[];
};

/** The destination is where the group is going. Never infer that it is also their departure city. */
export function dropDestinationAsOrigin<T extends OriginProfile>(
  profile: T,
  messages: { role: string; content: string }[],
): T {
  const multi = profile.flightType === "multi_city" || profile.flightType === "open_jaw";
  const destination = (multi && profile.cityStops?.[0]?.city) || profile.destination || profile.destinations?.[0];
  if (!destination) return profile;
  const wrong = (o: unknown) => sameCityName(o, destination) && !statedDeparture(messages, String(o));
  const origins = profile.origins || [];
  if (!wrong(profile.origin) && !origins.some(wrong)) return profile;
  const kept = origins.filter((o) => !wrong(o));
  const origin = profile.origin && !wrong(profile.origin) ? profile.origin : kept[0];
  return { ...profile, origin, origins: kept };
}
