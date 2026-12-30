/** Curated trip cover photos. Never use the dark-green + yellow Travis placeholder. */

export const MADRID_WEDDING_COVER = "/images/trips/madrid-wedding-cover.jpg";

/** Brand-styled fallback for non-Madrid trips (not Plaza Mayor). */
export const DEFAULT_TRIP_COVER = "/images/trips/destination-coast.jpg";

const DESTINATION_PRESETS: Array<{ match: RegExp; url: string }> = [
  { match: /madrid|viñuelas|vinuelas|toledo/i, url: "/images/trips/destination-madrid.jpg" },
  {
    match: /tulum|cancun|cancún|riviera maya|playa del carmen|cozumel|cabo|puerto vallarta|mexico/i,
    url: "/images/trips/destination-coast.jpg",
  },
  { match: /lisbon|lisboa|portugal|ibiza|mallorca|faro|algarve/i, url: "/images/trips/destination-coast.jpg" },
  { match: /tokyo|japan|kyoto|bali|bangkok|phuket/i, url: "/images/trips/destination-garden.jpg" },
  { match: /reykjav|iceland/i, url: "/images/trips/destination-garden.jpg" },
  { match: /spain|barcelona|seville|granada/i, url: "/images/trips/destination-madrid.jpg" },
];

/** Stub gallery used by "Generate with Travis" until AI is live. */
export const GENERATED_COVER_PRESETS = [
  MADRID_WEDDING_COVER,
  "/images/trips/destination-madrid.jpg",
  "/images/trips/destination-coast.jpg",
  "/images/trips/destination-garden.jpg",
];

export function isMadridWeddingCover(url?: string | null): boolean {
  return Boolean(url && /madrid-wedding-cover|\/plan\/splash\/madrid-group/i.test(url));
}

export function isPlaceholderCover(url?: string | null): boolean {
  if (!url) return true;
  return (
    url.includes("og-image") ||
    url.includes("voyager") ||
    url.includes("travis-body") ||
    url.endsWith(".svg")
  );
}

export function coverForDestination(destination?: string | null): string {
  const dest = (destination || "").trim();
  if (!dest) return DEFAULT_TRIP_COVER;
  for (const preset of DESTINATION_PRESETS) {
    if (preset.match.test(dest)) return preset.url;
  }
  return DEFAULT_TRIP_COVER;
}

export function resolveTripCover(opts: {
  coverImageUrl?: string | null;
  destination?: string | null;
}): string {
  if (
    opts.coverImageUrl &&
    !isPlaceholderCover(opts.coverImageUrl) &&
    !isMadridWeddingCover(opts.coverImageUrl)
  ) {
    return opts.coverImageUrl;
  }
  return coverForDestination(opts.destination);
}

export function buildCoverPrompt(opts: {
  destination?: string | null;
  occasion?: string | null;
  vibe?: string | null;
  travelerNames?: string[];
}): string {
  const dest = (opts.destination || "the destination").trim();
  const occasion = (opts.occasion || opts.vibe || "group trip").trim();
  const crew =
    opts.travelerNames && opts.travelerNames.length
      ? opts.travelerNames.filter(Boolean).slice(0, 6).join(", ")
      : "friends";
  return `Travel cover photo of ${dest}, ${occasion}, warm evening light, cinematic 16:10, soft focus on place and atmosphere, crew of ${crew}, no text overlay.`;
}

export function pickGeneratedCover(seed?: string): string {
  const list = GENERATED_COVER_PRESETS;
  if (!seed) return list[0];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return list[h % list.length];
}
