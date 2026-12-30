import type { TripProfile } from "@/lib/ai/trip-profile";
import type { TripGroupProfile } from "@/lib/ai/trip-group";
import { isPlaceholderGuestName, type GuestRosterEntry, type TravelerType } from "@/lib/ai/traveler-mix";
import { NAME_QUESTION } from "@/lib/ai/traveler-curation";

export type CrewPerson = {
  name: string;
  relationship?: string;
  ageGroup?: "adult" | "child" | "infant";
  age?: number;
  rooming?: TravelerType;
  partnerName?: string;
  interests?: string[];
  dietary?: string;
  captain?: boolean;
  surprise?: boolean;
};

const norm = (s?: string | null) =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
const esc = (s: string) => s.replace(new RegExp("[.*+?^" + "\\$" + "{}()|[\\]\\\\]", "g"), "\\$&");
const uniq = (values: string[]) => [...new Set(values.filter(Boolean))];

const PARTNER = /\b(?:wife|husband|partner|girlfriend|boyfriend|fianc[eé]e?|spouse|esposa|esposo|pareja|novia|novio)\b/i;
const SELF = /^(?:self|me|myself|i|captain|organizer|organiser|user|speaker|trip organizer|yo)$/i;
const INFANT = /\b(?:infant|baby|newborn|beb[eé])\b/i;
const CHILD = /\b(?:son|daughter|child|children|kid|kids|toddler|teen|teenager|grandson|granddaughter|nephew|niece|hijo|hija|ni[nñ]o|ni[nñ]a)\b/i;
const ABSENT = /\b(?:not coming|isn't coming|is not coming|won't come|won't be coming|can't come|cannot come|not joining|isn't joining|staying home|no viene)\b/i;

const RELATIONS =
  "wife|husband|partner|girlfriend|boyfriend|fiancée|fiancé|fiancee|fiance|spouse|" +
  "son|daughter|child|kid|baby|infant|toddler|brother|sister|mom|mum|mother|dad|father|" +
  "cousin|nephew|niece|best friend|friend|grandma|grandmother|grandpa|grandfather|" +
  "esposa|esposo|pareja|hijo|hija|hermano|hermana|amiga|amigo";

function ageFrom(text: string): number | undefined {
  const patterns = [
    /\((\d{1,2})(?:\s*(?:years?(?:\s*old)?|y\/?o|yrs?))?\)/i,
    /\b(?:age[d]?|is|turns?|turning)\s+(\d{1,2})\b(?!\s*(?:nights?|days?|weeks?|months?))/i,
    /\b(\d{1,2})\s*[- ]?\s*(?:years?|yrs?)(?:\s*[- ]?\s*old)?\b/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      const n = Number(m[1]);
      if (n >= 0 && n <= 120) return n;
    }
  }
  const months = text.match(/\b(\d{1,2})\s*[- ]?months?(?:\s*[- ]?old)?\b/i);
  if (months && Number(months[1]) < 24) return Math.floor(Number(months[1]) / 12);
  return undefined;
}

function classify(p: CrewPerson, context = ""): CrewPerson {
  const age = p.age ?? ageFrom(context);
  let ageGroup = p.ageGroup;
  if (age !== undefined) ageGroup = age < 2 ? "infant" : age < 18 ? "child" : "adult";
  else if (!ageGroup) {
    if (INFANT.test(p.relationship || "")) ageGroup = "infant";
    else if (CHILD.test(p.relationship || "") && !/\badult\b/i.test(context)) ageGroup = "child";
    else if (/\binfant|newborn\b/i.test(context)) ageGroup = "infant";
    else if (p.relationship) ageGroup = "adult";
  }
  let rooming = p.rooming;
  if (/\b(?:own room|private room|separate room|solo room|single room|sleeps? alone)\b/i.test(context)) rooming = "solo";
  else if (/\b(?:shar(?:e|es|ing)|shared room|bunk)\b/i.test(context) && rooming !== "couple") rooming = "shared";
  return { ...p, ...(age !== undefined ? { age } : {}), ...(ageGroup ? { ageGroup } : {}), ...(rooming ? { rooming } : {}) };
}

function contextsFor(messages: string[], name: string): string[] {
  const out: string[] = [];
  const pattern = new RegExp("(^|[^\\p{L}])" + esc(norm(name)) + "(?=$|[^\\p{L}])", "u");
  for (const message of messages) {
    for (const clause of message.split(/[,;!?\n]+|\.(?!\d)/)) {
      for (const part of clause.split(/\s+and\s+/i)) {
        if (name && pattern.test(norm(part))) out.push(part);
      }
    }
  }
  return out;
}

/** Extract clearly introduced traveler names from the user's own words. */
export function peopleFromMessages(messages: string[]): CrewPerson[] {
  const out: CrewPerson[] = [];
  const N = "\\p{Lu}[\\p{L}'’-]*";
  for (const raw of messages) {
    const text = raw.replace(/’/g, "'");
    const rel = new RegExp(
      "(?:^|[^\\p{L}])(?:[Mm]y|[Oo]ur|[Mm]i)\\s+(?:(?:\\d{1,2}[- ]year[- ]old|little|baby|young|older|younger)\\s+)?(" +
        RELATIONS + ")\\s+(?:(?:named|called)\\s+)?(" + N + ")",
      "gu",
    );
    for (const m of text.matchAll(rel)) out.push({ name: m[2]!, relationship: m[1]! });

    const plural = new RegExp(
      "(?:^|[^\\p{L}])(?:[Mm]y|[Oo]ur|[Tt]he)\\s+(kids|children|sons|daughters|brothers|sisters|friends|twins)\\s*:?\\s*(" +
        N + "(?:\\s*\\(\\d{1,2}\\))?(?:\\s*(?:,\\s*(?:and\\s+)?|and\\s+|&\\s*)" + N + "(?:\\s*\\(\\d{1,2}\\))?)*)",
      "gu",
    );
    for (const m of text.matchAll(plural)) {
      const r = m[1]!;
      const relationship = /^(?:kids|children|twins)$/.test(r) ? "child"
        : r === "sons" ? "son" : r === "daughters" ? "daughter"
        : r === "brothers" ? "brother" : r === "sisters" ? "sister" : "friend";
      for (const name of m[2]!.match(new RegExp(N, "gu")) || []) out.push({ name, relationship });
    }

    const list = text.match(/(?:^|[.!?\n]\s*|\b(?:it's|its|it is|travelers are|coming are)\s+)((?:me|i)\s*(?:,|and|&)\s*[^.!?\n]+)/i);
    if (list) {
      for (const part of list[1]!.split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/i)) {
        const bare = part.trim().match(/^(\p{Lu}[\p{L}'’-]+)(?:\s*\((\d{1,2})\))?$/u);
        if (bare && !/^(?:I|January|February|March|April|May|June|July|August|September|October|November|December)$/.test(bare[1]!)) {
          out.push({ name: bare[1]!, ...(bare[2] ? { age: Number(bare[2]) } : {}) });
        }
      }
    }
    const self = text.match(/(?:^|[\s,])(?:[Mm]y name is|[Cc]all me)\s+(\p{Lu}[\p{L}'’-]+)/u);
    if (self) out.push({ name: self[1]!, relationship: "captain", captain: true });
  }
  return out.filter((p) => !isPlaceholderGuestName(p.name));
}

function entryNames(g: GuestRosterEntry): string[] {
  if (g.placeholder) return [];
  return [g.name, ...(g.travelerType === "couple" && !g.individual && g.partnerName ? [g.partnerName] : [])];
}

export function crewSize(roster: GuestRosterEntry[]): number {
  return roster.reduce((sum, g) => sum + (g.travelerType === "couple" && !g.individual ? 2 : 1), 0);
}

/** Legacy couple entries represent two people; generated entries represent one. */
export function crewMixCounts(roster: GuestRosterEntry[]): { couples: number; solos: number; shared: number } {
  let couples = 0, individualCouples = 0, solos = 0, shared = 0;
  for (const g of roster) {
    if (g.travelerType === "couple") {
      if (g.individual) individualCouples++;
      else couples++;
    } else if (g.travelerType === "solo") solos++;
    else shared++;
  }
  return { couples: couples + Math.floor(individualCouples / 2), solos, shared: shared + individualCouples % 2 };
}

export type CrewInput = {
  profile: Partial<TripProfile>;
  partySize: number;
  captainName?: string;
  messages?: string[];
  existing?: GuestRosterEntry[];
  removed?: string[];
};

const defaultRooming = (size: number): TravelerType => size === 1 ? "solo" : "shared";

/** Map known people onto stable traveler profiles whose seat count follows party size. */
export function mapTripCrew(input: CrewInput): GuestRosterEntry[] {
  const size = Math.max(0, Math.min(50, Math.floor(input.partySize || 0)));
  if (!size) return [];
  const profile = input.profile || {};
  const group: TripGroupProfile | undefined = profile.groupProfile;
  const messages = input.messages || [];
  const existing = Array.isArray(input.existing)
    ? input.existing.filter((g) => g && typeof g.name === "string")
    : [];
  const removed = new Set((input.removed || []).map(norm));
  const candidates: CrewPerson[] = [];

  const add = (person: CrewPerson) => {
    let p = { ...person, name: person.name.trim() };
    if (!p.name) return;
    if (SELF.test(p.name)) {
      const old = existing.find((g) => g.claimStatus === "captain");
      if (!input.captainName && !old) return;
      p = { ...p, name: old?.name || input.captainName!.trim(), captain: true, relationship: "captain" };
    }
    if (!p.captain && (isPlaceholderGuestName(p.name) || /^traveler\s*\d*$/i.test(p.name))) return;
    const contexts = contextsFor(messages, p.name);
    if (contexts.length && ABSENT.test(contexts[contexts.length - 1]!)) return;
    const previous = candidates.find((c) => norm(c.name) === norm(p.name));
    if (!previous) { candidates.push(p); return; }
    const target = previous as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(p)) {
      if (v === undefined || v === null || v === "") continue;
      if (k === "interests") previous.interests = uniq([...(previous.interests || []), ...(v as string[])]);
      else if (target[k] === undefined || k === "surprise" || (k === "rooming" && v === "couple")) target[k] = v;
    }
  };

  for (const p of group?.people || []) {
    if (!p.name) continue;
    const notes = p.notes || "";
    const diet = uniq([
      ...(p.preferences?.food || []).filter((f) => /vegan|vegetarian|kosher|halal|gluten|allerg|lactose|dairy|nut|pescatarian/i.test(f)),
      ...[...notes.matchAll(/\b(?:vegan|vegetarian|kosher|halal|gluten[- ]free|lactose[- ]intolerant|pescatarian|allergic to \p{L}+)\b/giu)].map((m) => m[0]),
    ]);
    add(classify({
      name: p.name,
      ...(p.relation ? { relationship: p.relation } : {}),
      interests: uniq([...(p.interests || []), ...(p.preferences?.interests || []), ...(p.preferences?.activities || [])]),
      ...(diet.length ? { dietary: diet.join(", ") } : {}),
      ...(p.relation && SELF.test(p.relation) ? { captain: true } : {}),
    }, notes));
  }

  for (const g of profile.guestRoster || []) {
    if (!g?.name || g.placeholder) continue;
    if (g.travelerType === "couple" && g.partnerName) {
      add({ name: g.name, rooming: "couple", partnerName: g.partnerName, ...(g.dietary ? { dietary: g.dietary } : {}) });
      add({ name: g.partnerName, rooming: "couple", partnerName: g.name });
    } else {
      add({ name: g.name, rooming: g.travelerType, ...(g.dietary ? { dietary: g.dietary } : {}) });
    }
  }
  for (const p of peopleFromMessages(messages)) add(p);

  let captain = candidates.find((c) => c.captain);
  const account = norm(input.captainName);
  if (!captain && account) captain = candidates.find((c) => norm(c.name) === account || norm(c.name) === account.split(" ")[0]);
  const existingCaptain = existing.find((g) => g.claimStatus === "captain");
  if (!captain && existingCaptain) captain = candidates.find((c) => norm(c.name) === norm(existingCaptain.name));
  if (!captain && account) {
    const prefixes = candidates.filter((c) => {
      const n = norm(c.name);
      return n.length >= 3 && !account.includes(" ") && account.length > n.length && account.startsWith(n);
    });
    if (prefixes.length === 1) captain = prefixes[0];
  }
  if (captain) {
    captain.captain = true;
    captain.relationship = !captain.relationship || SELF.test(captain.relationship)
      ? "captain"
      : /\bcaptain\b/i.test(captain.relationship) ? captain.relationship : "captain, " + captain.relationship;
    captain.ageGroup ||= "adult";
    candidates.splice(candidates.indexOf(captain), 1);
    candidates.unshift(captain);
  } else if ((input.captainName?.trim() || existingCaptain) && candidates.length < size) {
    captain = { name: existingCaptain?.name || input.captainName!.trim(), captain: true, relationship: "captain", ageGroup: "adult" };
    candidates.unshift(captain);
  }

  for (const k of group?.keyPeople || []) {
    const person = k.person.trim();
    const key = norm(person).replace(/^(my|our|the)\s+/, "");
    let found = candidates.find((c) => norm(c.name) === key) ||
      candidates.find((c) => c.relationship && norm(c.relationship).replace(/^(my|our|the)\s+/, "") === key);
    if (!found && /^(me|myself|i|you|captain|self)$/.test(key)) found = captain;
    if (!found) {
      if (/^(my|our|the)\s+/i.test(person) ||
          /^(wife|husband|partner|girlfriend|boyfriend|bride|groom|bridegroom|birthday (?:boy|girl|person)|mom|mother|dad|father|friend|friends|family|me|myself|i|everyone|us|we)$/i.test(person)) continue;
      add({ name: person, relationship: k.role, ...(k.surprise ? { surprise: true } : {}) });
      found = candidates.find((c) => norm(c.name) === norm(person));
    }
    if (found) {
      const role = k.role.trim();
      if (role && !found.relationship) found.relationship = role;
      else if (role && found.relationship && !norm(found.relationship).includes(norm(role))) found.relationship += ", " + role;
      if (k.surprise) found.surprise = true;
    }
  }

  for (const c of candidates) {
    const contexts = contextsFor(messages, c.name);
    Object.assign(c, classify(c, contexts.join(" | ")));
    if (!c.dietary) {
      const d = contexts.map((t) => t.match(/\b(?:is|eats?|keeps?)\s+(vegan|vegetarian|kosher|halal|pescatarian|gluten[- ]free)\b/i)?.[1]).find(Boolean);
      if (d) c.dietary = d;
    }
  }

  const partners = candidates.filter((c) => !c.captain && c.relationship &&
    /^(?:(?:my|our|mi)\s+)?(?:wife|husband|partner|girlfriend|boyfriend|fianc[eé]e?|spouse|esposa|esposo|pareja|novia|novio)\b/i.test(c.relationship));
  if (partners.length === 1 && captain) {
    const p = partners[0]!;
    const separate = p.rooming === "solo" || /\b(?:separate|own) rooms?\b/i.test(messages.join("\n"));
    if (!separate && p.ageGroup !== "child" && p.ageGroup !== "infant") {
      p.rooming = "couple"; p.partnerName = captain.name;
      captain.rooming = "couple"; captain.partnerName = p.name;
    }
  } else if (!partners.length && captain && size === 2 && !captain.rooming) {
    const unnamed = group?.people?.some((p) => !p.name && p.relation && PARTNER.test(p.relation));
    if (unnamed || /^(?:a )?couple$|honeymoon/i.test(group?.relationship || "") || profile.attendees?.couples === 1) {
      captain.rooming = "couple";
    }
  }

  const everyoneOwn = /\b(?:everyone|each of us|all of us|we all)\s+(?:wants?|needs?|gets?|has|have|will have)?\s*(?:their own|our own|separate|private|individual)\s+rooms?\b/i.test(messages.join("\n"));
  const captainName = captain?.name;
  const roomGroup = (g: GuestRosterEntry): string => {
    if (g.travelerType === "couple") {
      return "couple:" + (g.partnerName ? [norm(g.name), norm(g.partnerName)].sort().join("&") : captainName ? norm(captainName) : g.id);
    }
    return g.travelerType === "solo" ? "solo:" + g.id : "shared";
  };

  const result: GuestRosterEntry[] = [];
  const slots: GuestRosterEntry[] = [];
  for (const g of existing) {
    if (g.placeholder && g.claimStatus !== "claimed" && g.claimStatus !== "captain") slots.push({ ...g });
    else result.push({ ...g });
  }
  if (!existing.length) slots.push(...initialSlots(profile, size));

  const ids = new Set([...existing, ...slots].map((g) => g.id));
  const newId = (base: string) => {
    let id = base, n = 2;
    while (ids.has(id)) id = base + "-" + n++;
    ids.add(id);
    return id;
  };
  if (existing.length) {
    let free = size - crewSize(result) - slots.length;
    let n = 1;
    while (free-- > 0) slots.push({ id: newId("crew:traveler-" + n++), name: "", placeholder: true, individual: true, source: "chat", travelerType: defaultRooming(size) });
  }

  const pending: CrewPerson[] = [];
  for (const c of candidates) {
    if (!c.captain && removed.has(norm(c.name))) continue;
    let i = result.findIndex((g) => entryNames(g).some((n) => norm(n) === norm(c.name)));
    if (i < 0 && c.captain) i = result.findIndex((g) => g.claimStatus === "captain");
    if (i < 0) { pending.push(c); continue; }
    const old = result[i]!;
    if (old.source !== "chat" || old.claimStatus === "claimed") {
      const kept = { ...old, ...(c.surprise ? { surprise: true } : {}) };
      if (old.source === "chat") {
        if (!kept.interests?.length && c.interests?.length) kept.interests = c.interests;
        if (!kept.dietary && c.dietary) kept.dietary = c.dietary;
        if (!kept.relationship && c.relationship) kept.relationship = c.relationship;
      }
      result[i] = kept;
      continue;
    }
    const rooming = c.rooming || (everyoneOwn ? "solo" : old.rooming || old.travelerType || defaultRooming(size));
    const next: GuestRosterEntry = {
      ...old,
      name: c.name,
      travelerType: rooming,
      rooming,
      ...(c.ageGroup ? { ageGroup: c.ageGroup } : {}),
      ...(c.age !== undefined ? { age: c.age } : {}),
      ...(c.relationship ? { relationship: c.relationship } : {}),
      ...(c.interests?.length ? { interests: uniq([...(old.interests || []), ...c.interests]) } : {}),
      ...(c.dietary ? { dietary: c.dietary } : {}),
      ...(c.partnerName ? { partnerName: c.partnerName } : {}),
      ...(c.surprise ? { surprise: true } : {}),
    };
    if (rooming !== "couple") delete next.partnerName;
    next.roomingGroup = rooming === "couple" && !next.partnerName && old.roomingGroup ? old.roomingGroup : roomGroup(next);
    result[i] = next;
  }

  const assigned = new Map<CrewPerson, GuestRosterEntry>();
  const priority = (p: CrewPerson) => p.captain ? 0 : p.ageGroup === "child" || p.ageGroup === "infant" ? 1 : p.rooming ? 2 : 3;
  for (const c of [...pending].sort((a, b) => priority(a) - priority(b))) {
    let best = -1, bestScore = -Infinity;
    slots.forEach((slot, i) => {
      let score = -i * 0.001;
      if (c.ageGroup && slot.ageGroup) score += c.ageGroup === slot.ageGroup ? 8 : -12;
      if (c.age !== undefined && slot.age !== undefined) score += c.age === slot.age ? 6 : -4;
      if (c.rooming && slot.rooming) score += c.rooming === slot.rooming ? 4 : -3;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    if (best >= 0) assigned.set(c, slots.splice(best, 1)[0]!);
  }

  for (const c of pending) {
    const slot = assigned.get(c);
    if (!slot || crewSize(result) >= size) continue;
    const id = slot.id;
    const ageGroup = c.ageGroup || slot.ageGroup || "adult";
    const age = c.age ?? ((!c.ageGroup || c.ageGroup === slot.ageGroup) ? slot.age : undefined);
    let rooming = c.rooming || (everyoneOwn ? "solo" : slot.rooming) || defaultRooming(size);
    if ((ageGroup === "child" || ageGroup === "infant") && rooming === "couple" && !c.rooming) rooming = "shared";
    const entry: GuestRosterEntry = {
      ...(slot.memberId ? { memberId: slot.memberId } : {}),
      id,
      name: c.name,
      individual: true,
      travelerType: rooming,
      rooming,
      ageGroup,
      source: "chat",
      claimStatus: c.captain ? "captain" : "open",
      ...(age !== undefined ? { age } : {}),
      ...(c.relationship ? { relationship: c.relationship } : {}),
      ...(rooming === "couple" && c.partnerName ? { partnerName: c.partnerName } : {}),
      ...(c.interests?.length ? { interests: c.interests } : {}),
      ...(c.dietary ? { dietary: c.dietary } : {}),
      ...(c.surprise ? { surprise: true } : {}),
    };
    entry.roomingGroup = roomGroup(entry);
    result.push(entry);
  }

  while (crewSize(result) > size) {
    let i = -1;
    for (let j = result.length - 1; j >= 0; j--) {
      if (result[j]!.source === "chat" && result[j]!.claimStatus === "open") { i = j; break; }
    }
    if (i < 0) break;
    result.splice(i, 1);
  }

  const ci = result.findIndex((g) => g.claimStatus === "captain");
  if (ci > 0 && result[ci]!.source === "chat") result.unshift(...result.splice(ci, 1));

  let number = 1;
  while (crewSize(result) < size) {
    while (result.some((g) => g.placeholder && g.name === "Traveler " + number)) number++;
    const slot = slots.shift();
    const rooming = slot?.rooming;
    result.push({
      ...(slot?.memberId ? { memberId: slot.memberId } : {}),
      id: slot?.id || newId("crew:traveler-" + number),
      name: "Traveler " + number,
      shortLabel: "T" + number,
      placeholder: true,
      individual: true,
      source: "chat",
      claimStatus: "open",
      ageGroup: slot?.ageGroup || "adult",
      ...(slot?.age !== undefined ? { age: slot.age } : {}),
      travelerType: rooming || defaultRooming(size),
      ...(rooming ? { rooming } : {}),
      ...(slot?.roomingGroup ? { roomingGroup: slot.roomingGroup } : {}),
    });
    number++;
  }

  const cap = result.find((g) => g.claimStatus === "captain");
  if (cap?.travelerType === "couple" && cap.individual &&
      !result.some((g) => g !== cap && g.roomingGroup === cap.roomingGroup)) {
    const p = result.find((g) => g.placeholder && g.travelerType === "couple") ||
      result.find((g) => g.placeholder && g.ageGroup === "adult");
    if (p) { p.travelerType = "couple"; p.rooming = "couple"; p.roomingGroup = cap.roomingGroup; }
  }
  // Keep each existing profile in its original position when it receives a name.
  if (existing.length) {
    const order = new Map(existing.map((g, i) => [g.id, i]));
    result.sort((a, b) => (order.get(a.id) ?? existing.length) - (order.get(b.id) ?? existing.length));
  }

  const captainIndex = result.findIndex((g) => g.claimStatus === "captain");
  if (captainIndex > 0 && result[captainIndex]!.source === "chat") result.unshift(...result.splice(captainIndex, 1));
  return result;
}

function initialSlots(profile: Partial<TripProfile>, size: number): GuestRosterEntry[] {
  const ages = (profile.attendees?.childrenAges || []).slice(0, Math.max(0, size - 1));
  const mix = profile.travelerMix?.travelerCount ? profile.travelerMix : profile.attendees;
  const rooms: Array<{ rooming?: TravelerType; roomingGroup?: string }> = [];
  const adults = size - ages.length;
  const couples = Math.min(mix?.couples || 0, Math.floor(adults / 2));
  const solos = Math.min(mix?.solos || 0, adults - couples * 2);
  for (let i = 0; i < couples; i++) {
    rooms.push({ rooming: "couple", roomingGroup: "couple:" + (i + 1) });
    rooms.push({ rooming: "couple", roomingGroup: "couple:" + (i + 1) });
  }
  for (let i = 0; i < solos; i++) rooms.push({ rooming: "solo", roomingGroup: "solo:" + (i + 1) });
  for (let i = 0; i < (mix?.shared || 0); i++) rooms.push({ rooming: "shared", roomingGroup: "shared" });

  return Array.from({ length: size }, (_, i) => {
    const age = i >= adults ? ages[i - adults] : undefined;
    const room = rooms[i] || (size === 1 ? { rooming: "solo" as const } : {});
    return {
      id: "crew:traveler-" + (i + 1),
      name: "Traveler " + (i + 1),
      placeholder: true,
      individual: true,
      source: "chat" as const,
      claimStatus: "open" as const,
      ageGroup: age === undefined ? "adult" as const : age < 2 ? "infant" as const : "child" as const,
      ...(age !== undefined ? { age } : {}),
      travelerType: room.rooming || defaultRooming(size),
      ...room,
    };
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Meta = Record<string, any>;

export function tripCrewProfile(meta: Meta): Partial<TripProfile> {
  const intake = (meta.intakeProfile || {}) as Partial<TripProfile>;
  const brief = (meta.tripBrief?.profile || {}) as Partial<TripProfile>;
  return {
    ...brief,
    ...intake,
    groupProfile: intake.groupProfile || brief.groupProfile,
    guestRoster: intake.guestRoster?.length ? intake.guestRoster : brief.guestRoster,
  };
}

export function mapMetadataCrew(meta: Meta, options: { partySize?: number; captainName?: string; existing?: GuestRosterEntry[] } = {}): GuestRosterEntry[] {
  const profile = tripCrewProfile(meta);
  const partySize = options.partySize || Number(meta.travelerCount) || Number(meta.plan?.party?.travelers) ||
    profile.travelerMix?.travelerCount || profile.attendees?.travelerCount || 0;
  const messages: string[] = Array.isArray(meta.travisChat)
    ? meta.travisChat.filter((m: Meta) => m && m.role === "user" && typeof m.content === "string").map((m: Meta) => m.content as string)
    : [];
  // A direct answer to a question about names can be just "Ana, Leo and Mia".
  let previousAssistant = "";
  const contextual: CrewPerson[] = [];
  for (const m of Array.isArray(meta.travisChat) ? meta.travisChat as Meta[] : []) {
    if (!m || typeof m.content !== "string") continue;
    if (m.role === "assistant") { previousAssistant = m.content; continue; }
    if (m.role !== "user") continue;
    if (/[?¿]/.test(previousAssistant) && NAME_QUESTION.test(previousAssistant)) {
      const parts = m.content.trim().replace(/[.!]$/, "").split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*|\s+y\s+/iu);
      const parsed: CrewPerson[] = [];
      let valid = parts.length > 0;
      for (const part of parts) {
        const t = part.trim();
        if (/^(?:me|myself|i|yo)$/i.test(t)) continue;
        const match = t.match(/^(\p{Lu}[\p{L}'’-]+)(?:\s*\((\d{1,2})\))?$/u);
        if (!match) { valid = false; break; }
        parsed.push({ name: match[1]!, ...(match[2] ? { age: Number(match[2]) } : {}) });
      }
      if (valid) contextual.push(...parsed);
    }
    previousAssistant = "";
  }
  const contextualProfile: Partial<TripProfile> = contextual.length
    ? {
        ...profile,
        groupProfile: {
          ...(profile.groupProfile || { people: [], keyPeople: [] }),
          people: [
            ...(profile.groupProfile?.people || []),
            ...contextual.map((p) => ({ name: p.name, interests: [], ...(p.age !== undefined ? { notes: "age " + p.age } : {}) })),
          ],
        },
      }
    : profile;
  return mapTripCrew({
    profile: contextualProfile,
    partySize,
    captainName: options.captainName || (typeof meta.captainName === "string" ? meta.captainName : undefined),
    messages,
    existing: options.existing || (Array.isArray(meta.guestRoster) ? meta.guestRoster : []),
    removed: Array.isArray(meta.crewRemoved) ? meta.crewRemoved : [],
  });
}

/** Adding a person in Edit trip fills an unnamed seat before increasing the party. */
export function createCrewAddition(roster: GuestRosterEntry[], guest: GuestRosterEntry): GuestRosterEntry[] {
  if (!roster.some((g) => g.individual)) return [...roster, guest];
  const additions: GuestRosterEntry[] = [{
    id: guest.id,
    name: guest.name,
    individual: true,
    source: "manual",
    ageGroup: "adult",
    travelerType: guest.travelerType,
    rooming: guest.travelerType,
    claimStatus: "open",
  }];
  if (guest.travelerType === "couple" && guest.partnerName) {
    additions[0]!.partnerName = guest.partnerName;
    additions.push({
      id: guest.id + "-partner",
      name: guest.partnerName,
      individual: true,
      source: "manual",
      ageGroup: "adult",
      travelerType: "couple",
      rooming: "couple",
      partnerName: guest.name,
      claimStatus: "open",
    });
  }
  const next = [...roster];
  for (const addition of additions) {
    let i = next.findIndex((g) => g.placeholder && g.claimStatus === "open" &&
      g.ageGroup === "adult" && g.travelerType === addition.travelerType);
    if (i < 0) i = next.findIndex((g) => g.placeholder && g.claimStatus === "open" && g.ageGroup === "adult");
    if (i >= 0) {
      const slot = next[i]!;
      next[i] = { ...addition, id: slot.id, ...(slot.memberId ? { memberId: slot.memberId } : {}) };
    } else next.push(addition);
  }
  return next;
}

/** Preserve captain edits; later conversations merge by name and do not restore removed people. */
export function recordManualCrewEdit(before: GuestRosterEntry[], submitted: unknown, removed: string[] = []): {
  roster: GuestRosterEntry[];
  removed: string[];
} {
  const next = Array.isArray(submitted)
    ? submitted.filter((g): g is GuestRosterEntry => Boolean(g && typeof g === "object" && typeof (g as GuestRosterEntry).name === "string"))
    : [];
  const roster = next.map((g): GuestRosterEntry => {
    const old = before.find((b) => g.id && b.id === g.id);
    if (!old) {
      const created: GuestRosterEntry = {
        ...g,
        source: "manual",
        rooming: g.travelerType,
        individual: g.travelerType !== "couple",
        claimStatus: "open",
        ageGroup: g.ageGroup || "adult",
      };
      delete created.memberId;
      delete created.surprise;
      return created;
    }
    const merged: GuestRosterEntry = { ...old, ...g };
    if (old.memberId) merged.memberId = old.memberId;
    if (!merged.name.trim()) Object.assign(merged, { name: old.name, ...(old.placeholder ? { placeholder: true, shortLabel: old.shortLabel } : {}) });
    if (old.claimStatus) merged.claimStatus = old.claimStatus;
    if (old.surprise) merged.surprise = true;
    else delete merged.surprise;
    if (old.name !== g.name || old.travelerType !== g.travelerType || old.partnerName !== g.partnerName) {
      merged.source = "manual";
      merged.rooming = g.travelerType;
      if (old.travelerType !== g.travelerType) {
        delete merged.roomingGroup;
        merged.individual = old.individual || g.travelerType !== "couple";
        if (g.travelerType !== "couple") delete merged.partnerName;
      }
      if (old.placeholder && !/^Traveler\s+\d+$/i.test(g.name) && g.name.trim()) {
        delete merged.placeholder;
        delete merged.shortLabel;
      }
    }
    return merged;
  });
  const gone = before.flatMap((b) => {
    if (b.placeholder || b.claimStatus === "captain") return [];
    const current = roster.find((g) => g.id === b.id);
    if (!current) return entryNames(b);
    if (norm(current.name) !== norm(b.name)) return [b.name];
    return [];
  });
  return { roster, removed: uniq([...removed, ...gone]) };
}

/** Hide surprise travelers and private details from non-captains. */
export function redactCrewPayload<T>(value: T, roster: GuestRosterEntry[], isCaptain: boolean): T {
  if (isCaptain) return value;
  const secrets = roster.filter((g) => g.surprise);
  const hiddenNames = new Set(secrets.flatMap(entryNames).map(norm));
  const containsSecret = (s?: string) => Boolean(s && [...hiddenNames].some((n) => n && norm(s).includes(n)));

  const walk = (v: unknown, key?: string): unknown => {
    if (Array.isArray(v)) {
      if (key === "guestRoster" || key === "crew") {
        return v.flatMap((item, i): unknown[] => {
          const g = item as GuestRosterEntry;
          if (!g || typeof g !== "object") return [item];
          if (g.surprise || entryNames(g).some((n) => hiddenNames.has(norm(n)))) {
            const count = g.travelerType === "couple" && !g.individual ? 2 : 1;
            return Array.from({ length: count }, (_, j) => ({
              id: "hidden-traveler-" + (i + 1) + "-" + j,
              name: "Traveler",
              placeholder: true,
              individual: true,
              travelerType: "shared",
              claimStatus: "open",
            }));
          }
          const copy = { ...g };
          delete copy.notes;
          delete copy.interests;
          delete copy.dietary;
          delete copy.phoneNumber;
          delete copy.whatsappPhone;
          delete (copy as { socials?: string }).socials;
          if (containsSecret(copy.partnerName)) delete copy.partnerName;
          if (containsSecret(copy.roomingGroup)) delete copy.roomingGroup;
          return [copy];
        });
      }
      if (key === "members") {
        return v.map((m: Meta, i: number) => {
          if (m && typeof m === "object" && secrets.some((s) =>
            (s.memberId && s.memberId === m.id) || hiddenNames.has(norm(m.displayName)))) {
            return { id: "hidden-member-" + (i + 1), displayName: "Traveler", role: "guest", avatarUrl: null };
          }
          return walk(m);
        });
      }
      return v.map((item) => walk(item));
    }
    if (!v || typeof v !== "object") return v;
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return v;
    const out: Record<string, unknown> = {};
    for (const [k, item] of Object.entries(v as Record<string, unknown>)) {
      if (k === "crewRemoved") continue;
      out[k] = walk(item, k);
    }
    return out;
  };
  return walk(value) as T;
}

/** Public hint for the share-link picker. */
export function publicCrewHint(g: GuestRosterEntry | undefined): string | null {
  if (!g || g.surprise) return null;
  if (g.ageGroup === "infant") return "Infant";
  if (g.ageGroup === "child") return g.age !== undefined ? "Child, " + g.age : "Child";
  const relation = (g.relationship || "").split(",")[0]!.trim();
  if (!relation || /^(captain|self)$/i.test(relation) || /surprise|birthday/i.test(relation)) return null;
  return relation.charAt(0).toUpperCase() + relation.slice(1, 30);
}
