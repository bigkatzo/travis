/**
 * Three traveler types + dynamic room-mix math for Travis.
 * solo | shared | couple - with named guest roster extraction.
 * Zero long em dashes.
 */

export type TravelerType = "solo" | "shared" | "couple";

/** Live mix counts (Tab + lodging math). */
export type TravelerMix = {
  couples: number;
  solos: number;
  shared: number;
  /** People: couples*2 + solos + shared */
  travelerCount: number;
  /** Expense / Tab units: couples + solos + shared (couple = 1 unit) */
  expenseUnits: number;
  /** Private rooms needed: 1 per couple + 1 per solo */
  privateRooms: number;
  /** Shared spots that can flex into doubles / bunks / sofas */
  sharedSpots: number;
  /** Human label, e.g. "1 couple, 1 solo, 4 shared · 2 private rooms + 4 shared spots" */
  summary: string;
  roomsLabel: string;
};

export type GuestRosterEntry = {
  id: string;
  name: string;
  travelerType: TravelerType;
  /** Generated profiles describe one person, even when sharing a couple room. */
  individual?: boolean;
  ageGroup?: "adult" | "child" | "infant";
  age?: number;
  relationship?: string;
  rooming?: TravelerType;
  roomingGroup?: string;
  interests?: string[];
  placeholder?: boolean;
  shortLabel?: string;
  source?: "chat" | "manual";
  surprise?: boolean;
  /** Partner first name when travelerType is couple. */
  partnerName?: string;
  notes?: string;
  dietary?: string;
  /** Social handle or link the captain saved, e.g. Instagram. Private. */
  socials?: string;
  /** WhatsApp / phone identity (E.164 when known). */
  phoneNumber?: string;
  whatsappPhone?: string;
  /** Seat claim state for invite pickers. */
  claimStatus?: "open" | "claimed" | "captain";
  /** Linked trip_members.id once persisted. */
  memberId?: string;
};

export type TravelerMixSlice = {
  travelerMix?: TravelerMix;
  guestRoster?: GuestRosterEntry[];
  /** True when headcount is known but rooming preference is still open. */
  needsRoomingProbe?: boolean;
  /** Preferred flexible lodging when mostly/shared. */
  flexibleLodging?: boolean;
};

function slugId(name: string): string {
  return `guest:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "traveler"}`;
}

function allShareSoon(lower: string): boolean {
  return /\b(?:we(?:'re| are)? (?:all )?shar(?:e|ing)|everyone (?:can )?shar(?:e|ing)|the rest(?: of us)? (?:can )?shar(?:e|ing)|all sharing|don't mind sharing|hostels?|chalet|bunks?)\b/i.test(
    lower,
  );
}

/**
 * Synthetic names the model must never invent into the roster.
 * Covers User2, Partner1, Guest 3, Couple1Partner, adult4, member1, etc.
 */
const PLACEHOLDER_GUEST_RE =
  /^(user|partner|guest|friend|couple|solo|shared|traveler|traveller|person|adult|member|captain|someone|you|me)(?:\s*\d+)?$/i;

export function isPlaceholderGuestName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (PLACEHOLDER_GUEST_RE.test(trimmed)) return true;
  const compact = trimmed.replace(/\s+/g, "");
  if (/^(user|partner|guest|friend|couple|solo|shared|traveler|traveller|person|adult|member)\d+$/i.test(compact)) {
    return true;
  }
  if (/partner\d/i.test(compact) || /couple\d/i.test(compact)) return true;
  if (/^couple\d*partner\d*$/i.test(compact)) return true;
  return false;
}

export function emptyTravelerMix(): TravelerMix {
  return {
    couples: 0,
    solos: 0,
    shared: 0,
    travelerCount: 0,
    expenseUnits: 0,
    privateRooms: 0,
    sharedSpots: 0,
    summary: "Travelers TBD",
    roomsLabel: "Rooms TBD",
  };
}

/**
 * Normalize mix so couples*2 + solos + shared never invents extra people.
 * When couples*2 + solos already equals travelerCount, shared MUST be 0.
 */
export function normalizeTravelerCounts(input: {
  couples?: number;
  solos?: number;
  shared?: number;
  travelerCount?: number;
}): { couples: number; solos: number; shared: number; travelerCount: number } {
  let couples = Math.max(0, Math.floor(input.couples || 0));
  let solos = Math.max(0, Math.floor(input.solos || 0));
  let shared = Math.max(0, Math.floor(input.shared || 0));
  const accounted = couples * 2 + solos;
  const hinted =
    typeof input.travelerCount === "number" && input.travelerCount > 0
      ? Math.floor(input.travelerCount)
      : 0;

  if (hinted > 0 && accounted === hinted) {
    // Complete couple/solo breakdown (e.g. 3*2+2=8) — never invent shared.
    shared = 0;
  } else if (hinted > 0 && accounted > hinted) {
    // Prefer the explicit couple/solo breakdown; drop shared overflow.
    shared = 0;
  } else if (
    hinted > 0 &&
    accounted < hinted &&
    (couples > 0 || solos > 0)
  ) {
    // Partial couple/solo breakdown: remaining people are shared.
    shared = hinted - accounted;
  } else if (
    hinted > 0 &&
    accounted === 0 &&
    shared === 0
  ) {
    // Headcount-only (e.g. "6 of us") — do NOT invent a shared bucket yet.
    return { couples: 0, solos: 0, shared: 0, travelerCount: hinted };
  }

  const travelerCount = couples * 2 + solos + shared || hinted;
  return { couples, solos, shared, travelerCount };
}

/** Compute mix + room labels from counts. */
export function computeTravelerMix(input: {
  couples?: number;
  solos?: number;
  shared?: number;
  travelerCount?: number;
}): TravelerMix {
  const normalized = normalizeTravelerCounts(input);
  const couples = normalized.couples;
  const solos = normalized.solos;
  const shared = normalized.shared;
  const travelerCount = normalized.travelerCount;
  const expenseUnits = couples + solos + shared;
  const privateRooms = couples + solos;
  const sharedSpots = shared;

  const parts: string[] = [];
  if (couples) parts.push(`${couples} couple${couples === 1 ? "" : "s"}`);
  if (solos) parts.push(`${solos} solo${solos === 1 ? "" : "s"}`);
  if (shared) parts.push(`${shared} shared`);
  const mixLabel = parts.length ? parts.join(", ") : "Travelers TBD";

  const roomBits: string[] = [];
  if (privateRooms) {
    roomBits.push(
      `${privateRooms} private room${privateRooms === 1 ? "" : "s"}`,
    );
  }
  if (sharedSpots) {
    roomBits.push(
      `${sharedSpots} shared spot${sharedSpots === 1 ? "" : "s"}`,
    );
  }
  const roomsLabel =
    roomBits.length > 0
      ? roomBits.join(" + ")
      : travelerCount > 0
        ? "Confirm rooming"
        : "Rooms TBD";

  return {
    couples,
    solos,
    shared,
    travelerCount,
    expenseUnits,
    privateRooms,
    sharedSpots,
    summary:
      travelerCount > 0
        ? `${mixLabel} · ${travelerCount} travelers · ${roomsLabel}`
        : "Travelers TBD",
    roomsLabel,
  };
}

/** Build Nuitee-style occupancy rooms from a traveler mix. */
export function roomOccupanciesFromMix(
  mix: TravelerMix,
  childrenAges: number[] = [],
): Array<{ adults: number; children: number[]; label: string }> {
  const rooms: Array<{ adults: number; children: number[]; label: string }> =
    [];
  for (let i = 0; i < mix.couples; i += 1) {
    rooms.push({ adults: 2, children: [], label: "couple" });
  }
  for (let i = 0; i < mix.solos; i += 1) {
    rooms.push({ adults: 1, children: [], label: "solo" });
  }
  let remaining = mix.shared;
  while (remaining >= 2) {
    rooms.push({ adults: 2, children: [], label: "shared" });
    remaining -= 2;
  }
  if (remaining === 1) {
    rooms.push({ adults: 1, children: [], label: "shared" });
  }
  if (rooms.length === 0) {
    rooms.push({ adults: 2, children: [...childrenAges], label: "group" });
  } else if (childrenAges.length) {
    rooms[0] = {
      ...rooms[0]!,
      children: [...(rooms[0]!.children || []), ...childrenAges],
    };
  }
  return rooms;
}

/** Unique people referenced by roster (partners counted once). */
export function countNamedPeople(roster: GuestRosterEntry[]): number {
  const names = new Set<string>();
  for (const g of roster) {
    names.add(g.name.toLowerCase());
    if (g.partnerName) names.add(g.partnerName.toLowerCase());
  }
  return names.size;
}

/** Merge two mixes (later counts win when > 0). */
export function mergeTravelerMix(
  base: TravelerMix | undefined,
  patch: Partial<TravelerMix> | undefined,
): TravelerMix {
  if (!base && !patch) return emptyTravelerMix();
  return computeTravelerMix({
    couples: patch?.couples ?? base?.couples ?? 0,
    solos: patch?.solos ?? base?.solos ?? 0,
    shared: patch?.shared ?? base?.shared ?? 0,
  });
}

/** Upsert roster entries by case-insensitive name. */
export function mergeGuestRoster(
  base: GuestRosterEntry[] = [],
  patch: GuestRosterEntry[] = [],
): GuestRosterEntry[] {
  const byName = new Map<string, GuestRosterEntry>();
  for (const raw of [...base, ...patch]) {
    if (!raw.name || isPlaceholderGuestName(raw.name)) continue;
    const g: GuestRosterEntry =
      raw.partnerName && isPlaceholderGuestName(raw.partnerName)
        ? { ...raw, partnerName: undefined }
        : raw;
    const key = g.name.toLowerCase();
    const prior = byName.get(key);
    byName.set(key, prior ? { ...prior, ...g, id: prior.id || g.id } : { ...g });
  }
  return [...byName.values()];
}

const NAME =
  "([A-ZÀ-Ü][A-Za-zÀ-ÿ'’-]*(?:\\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ'’-]*)?)";

/**
 * Extract named guests + types from free text.
 * Examples:
 * - "Eitan is solo"
 * - "Rafa travels with Maia"
 * - "the rest of us can share"
 */
export function extractGuestRosterFromText(
  text: string,
  prior: GuestRosterEntry[] = [],
): GuestRosterEntry[] {
  const raw = text.trim();
  if (!raw) return [];
  const found: GuestRosterEntry[] = [];
  const push = (entry: GuestRosterEntry) => {
    if (!entry.name || entry.name.length < 2) return;
    if (isPlaceholderGuestName(entry.name)) return;
    if (entry.partnerName && isPlaceholderGuestName(entry.partnerName)) {
      entry = { ...entry, partnerName: undefined };
    }
    if (found.some((f) => f.name.toLowerCase() === entry.name.toLowerCase())) {
      return;
    }
    found.push(entry);
  };

  const couplePatterns: RegExp[] = [
    new RegExp(
      `\\b${NAME}\\s+travels?\\s+with\\s+${NAME}\\b`,
      "gi",
    ),
    new RegExp(
      `\\b${NAME}\\s+(?:and|&)\\s+${NAME}\\s+(?:are\\s+)?(?:a\\s+)?couples?\\b`,
      "gi",
    ),
    new RegExp(
      `\\b${NAME}\\s*&\\s*${NAME}\\b`,
      "g",
    ),
  ];
  const cleanName = (name: string) =>
    name
      .trim()
      .replace(/\s+(?:are|is|and|with|wants?|needs?)$/i, "")
      .replace(/[.,!;:]+$/g, "")
      .trim();

  for (const re of couplePatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      const a = cleanName(m[1]!);
      const b = cleanName(m[2]!);
      if (!a || /^(the|rest|us|we|they|everyone)$/i.test(a)) continue;
      push({
        id: slugId(a),
        name: a,
        travelerType: "couple",
        partnerName: b || undefined,
      });
    }
  }

  const soloRe = new RegExp(
    `\\b${NAME}\\s+(?:is|wants?|needs?)\\s+(?:a\\s+)?solo(?:\\s+room)?\\b|\\b${NAME}\\s+wants?\\s+(?:his|her|their)\\s+own\\s+(?:room|bed)\\b`,
    "gi",
  );
  let soloMatch: RegExpExecArray | null;
  while ((soloMatch = soloRe.exec(raw)) !== null) {
    const name = cleanName(soloMatch[1] || soloMatch[2] || "");
    if (!name || /^(the|rest|us|we)$/i.test(name)) continue;
    push({ id: slugId(name), name, travelerType: "solo" });
  }

  const sharedNamed = new RegExp(
    `\\b${NAME}\\s+(?:can|will|doesn't mind|does not mind)\\s+shar(?:e|ing)\\b`,
    "gi",
  );
  let sharedMatch: RegExpExecArray | null;
  while ((sharedMatch = sharedNamed.exec(raw)) !== null) {
    const name = cleanName(sharedMatch[1]!);
    if (
      !name ||
      /^(the|rest|us|we|everyone|of us|the rest|rest of us)$/i.test(name) ||
      /\bof\b/i.test(name)
    ) {
      continue;
    }
    push({ id: slugId(name), name, travelerType: "shared" });
  }

  return mergeGuestRoster(prior, found);
}

/** Infer mix counts from text + roster + prior headcount. */
export function inferTravelerMixFromText(
  text: string,
  options: {
    prior?: TravelerMix;
    roster?: GuestRosterEntry[];
    travelerCountHint?: number;
  } = {},
): TravelerMixSlice {
  const lower = text.toLowerCase();
  const prior = options.prior || emptyTravelerMix();
  const roster = options.roster || extractGuestRosterFromText(text);

  let couples = prior.couples;
  let solos = prior.solos;
  let shared = prior.shared;

  const couplesMatch = lower.match(/(\d+)\s+couples?/);
  if (couplesMatch) couples = Number(couplesMatch[1]);

  const soloCountMatch =
    lower.match(/(\d+)\s+solos?\b/) ||
    lower.match(/(\d+)\s+singles?\b/);
  if (soloCountMatch) solos = Number(soloCountMatch[1]);

  const sharedCountMatch = lower.match(/(\d+)\s+shared\b/);
  if (sharedCountMatch) shared = Number(sharedCountMatch[1]);

  // "with my partner / fiancée" => at least 1 couple (keep larger crew headcount).
  if (
    /\b(?:with my (?:partner|fianc[eé]e|fiancee|wife|husband|girlfriend|boyfriend)|me and my partner|my partner and i|just (?:the )?two of us|as a couple)\b/i.test(
      lower,
    ) &&
    !couplesMatch
  ) {
    couples = Math.max(couples, 1);
    if (!soloCountMatch) solos = 0;
    const hint = options.travelerCountHint || prior.travelerCount || 0;
    if (hint > 2) {
      shared = Math.max(0, hint - couples * 2 - solos);
    } else {
      shared = 0;
    }
  }

  // Named roster overrides counts when present (real names only).
  if (roster.length) {
    couples = roster.filter((g) => g.travelerType === "couple").length;
    solos = roster.filter((g) => g.travelerType === "solo").length;
    shared = roster.filter((g) => g.travelerType === "shared").length;
  }

  const peopleMatch =
    lower.match(/\b(?:we are|we're|group of|party of|crew of)\s*(\d{1,2})\b/) ||
    lower.match(/\b(\d{1,2})\s*(?:of us|friends|people|travelers|boys|girls)\b/);
  const headcount =
    options.travelerCountHint ||
    (peopleMatch ? Number(peopleMatch[1]) : 0) ||
    (couples > 0 || solos > 0
      ? normalizeTravelerCounts({ couples, solos, shared: 0 }).travelerCount
      : 0) ||
    prior.travelerCount ||
    0;

  // When couples*2 + solos already equals headcount, never invent shared.
  if (headcount > 0 && couples * 2 + solos === headcount) {
    shared = 0;
  } else if (
    headcount > 0 &&
    couples * 2 + solos < headcount &&
    !sharedCountMatch &&
    roster.length === 0 &&
    !allShareSoon(lower)
  ) {
    // Only fill shared from leftovers when the user didn't already specify
    // a complete couple/solo breakdown.
    if (!(couplesMatch && soloCountMatch)) {
      // leave shared for later allShare / rest-share logic
    } else {
      shared = 0;
    }
  }

  const allShare = allShareSoon(lower);
  const allPrivate =
    /\b(?:own rooms?|private rooms?|everyone wants? (?:their|his|her) own|no sharing)\b/i.test(
      lower,
    );
  const mixRooms =
    /\bmix of (?:both|rooms)|some (?:want|need) own|some shar(?:e|ing)\b/i.test(
      lower,
    );

  // Friends headcount with no couple/solo/shared detail yet.
  const friendsVibe =
    /\b(?:boys|girls|friends|guys|the crew|ski trip|bachelor|bachelorette)\b/i.test(
      lower,
    ) || headcount >= 3;
  const explicitCouples =
    Boolean(couplesMatch) ||
    /\bcouples?\b/.test(lower) ||
    roster.some((g) => g.travelerType === "couple");

  let needsRoomingProbe = false;
  let flexibleLodging = false;

  if (allShare && headcount > 0 && !explicitCouples && roster.length === 0) {
    shared = headcount;
    solos = 0;
    couples = 0;
    flexibleLodging = true;
  } else if (allPrivate && headcount > 0 && roster.length === 0) {
    solos = headcount;
    shared = 0;
    couples = couples; // keep if set
    if (!explicitCouples) couples = 0;
  } else if (mixRooms && headcount > 0 && roster.length === 0) {
    // Leave partial; probe for breakdown.
    needsRoomingProbe = true;
  } else if (
    headcount > 0 &&
    friendsVibe &&
    !explicitCouples &&
    couples === 0 &&
    solos === 0 &&
    shared === 0 &&
    roster.length === 0
  ) {
    needsRoomingProbe = true;
  }

  const namedPeople = countNamedPeople(roster);

  // "the rest of us can share" after named guests.
  if (
    roster.length &&
    /\bthe rest(?: of us)? (?:can )?shar(?:e|ing)\b/i.test(lower) &&
    headcount > 0
  ) {
    const remaining = Math.max(0, headcount - namedPeople);
    shared = Math.max(shared, remaining);
  }

  // If roster filled headcount without "rest", derive shared from leftovers.
  if (roster.length && headcount > 0) {
    if (namedPeople < headcount && shared === 0 && !allPrivate) {
      shared = headcount - namedPeople;
    }
  }

  const mix = computeTravelerMix({
    couples,
    solos,
    shared,
    travelerCount: headcount || undefined,
  });
  // If we only have a headcount probe, keep travelerCount for UI.
  if (needsRoomingProbe && mix.travelerCount === 0 && headcount > 0) {
    return {
      travelerMix: {
        ...emptyTravelerMix(),
        travelerCount: headcount,
        summary: `${headcount} travelers · rooming TBD`,
        roomsLabel: "Confirm rooming",
      },
      guestRoster: roster,
      needsRoomingProbe: true,
      flexibleLodging,
    };
  }

  if (mix.shared > 0 && mix.shared >= mix.solos + mix.couples) {
    flexibleLodging = true;
  }

  return {
    travelerMix: mix.travelerCount > 0 ? mix : prior.travelerCount ? prior : mix,
    guestRoster: roster,
    needsRoomingProbe,
    flexibleLodging,
  };
}

/** Natural friend-style rooming probe when mix is still open. */
export function roomingProbeMessage(input: {
  travelerCount?: number;
  purpose?: string;
  vibe?: string;
  destination?: string;
}): string {
  const n = input.travelerCount || 0;
  const ski =
    /ski|powder|apres/i.test(input.vibe || "") ||
    /ski|aspen|chamonix|niseko/i.test(input.destination || "");
  const boys =
    /boys|bachelor|guys/i.test(input.purpose || "") ||
    /boys|guys/i.test(input.vibe || "");

  if (ski) {
    return n
      ? `Sounds awesome. ${n} of you on a ski trip. Are we all sharing rooms or does anyone want their own? Thinking hostels, or a nice luxury chalet?`
      : `Sounds awesome. Are we all sharing rooms or does anyone want their own? Thinking hostels, or a nice luxury chalet?`;
  }
  if (boys) {
    return n
      ? `Love it. Crew of ${n}. Are we sharing rooms or does anyone want their own space?`
      : `Love it. Are we sharing rooms or does anyone want their own space?`;
  }
  return n
    ? `Got it, ${n} travelers. Are we all sharing rooms or does anyone want their own?`
    : `Are we all sharing rooms or does anyone want their own?`;
}

/** Contextual chips for the rooming probe beat. Always 3. */
export function roomingProbeChips(input: {
  flexibleLodging?: boolean;
  ski?: boolean;
}): string[] {
  if (input.ski) {
    return ["We're sharing", "Some want own rooms", "Luxury chalet"];
  }
  return ["We're sharing", "Own rooms", "Mix of both"];
}

/** Prompt block so Travis remembers named guests + types. */
export function buildTravelerMixPromptBlock(input: {
  travelerMix?: TravelerMix;
  guestRoster?: GuestRosterEntry[];
  needsRoomingProbe?: boolean;
}): string {
  const lines = [
    `Traveler types (non-negotiable):`,
    `- solo: 1 person who wants their own private room or bed (does not want to split with a friend).`,
    `- shared: 1 person open to splitting a room/bed. When the group is mostly shared, unlock flexible lodging (chalets, hostels, bunks, big houses, sofas/floors).`,
    `- couple: 2 people who share expenses (1 Tab unit) and need 1 private room of their own.`,
    `- Never invent couples from a headcount. "we are 8" / "with the boys" stays friends until they say couples or name pairings.`,
    `- Keep a live travelerMix ({ couples, solos, shared }) and guestRoster (names + travelerType + partnerName) as chat reveals details.`,
  ];

  if (input.needsRoomingProbe) {
    lines.push(
      `- Rooming still open: ask in a natural friend voice whether they share rooms or want private space, and offer stay styles that fit (hostel vs chalet when ski/friends).`,
    );
  }

  if (input.travelerMix && input.travelerMix.travelerCount > 0) {
    lines.push(`- Current mix: ${input.travelerMix.summary}`);
  }

  if (input.guestRoster?.length) {
    lines.push(`- Named crew (remember these; you are one of the gang):`);
    for (const g of input.guestRoster) {
      if (g.travelerType === "couple" && g.partnerName) {
        lines.push(
          `  · ${g.name} travels with ${g.partnerName} (couple, 1 private room, 1 Tab unit)`,
        );
      } else if (g.travelerType === "solo") {
        lines.push(`  · ${g.name} is solo (private room)`);
      } else {
        lines.push(`  · ${g.name} can share`);
      }
    }
  }

  return lines.join("\n");
}

/** Display label for a roster seat (couple shows both names). */
export function rosterSeatLabel(entry: GuestRosterEntry): string {
  if (entry.travelerType === "couple" && entry.partnerName && !entry.individual) {
    return `${entry.name} & ${entry.partnerName}`;
  }
  return entry.name;
}

/** Party size for a roster seat (couple = 2). */
export function rosterSeatPartySize(entry: GuestRosterEntry): number {
  return entry.travelerType === "couple" && !entry.individual ? 2 : 1;
}
