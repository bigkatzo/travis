import type { TripProfile } from "@/lib/ai/trip-profile";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";
import { isPlaceholderGuestName } from "@/lib/ai/traveler-mix";

type Msg = { role: string; content: string };

export const NAME_QUESTION =
  /\b(?:(?:what(?:'s| is| are)|which are)\s+(?:(?:their|your|the|his|her)\s+(?:[\p{L}]+\s+){0,2})?names?|what(?:'s| is)\s+.{1,30}\s+name|what (?:are|is) .{1,60} called|who (?:are|is) (?:the )?(?:other|rest|two|three|four|five|six|remaining)\b|what (?:should|can) i call|names of|c[oó]mo se llam(?:a|an)|qu[eé] nombres)\b/iu;

const self = /^(?:self|me|myself|captain|organizer|organizer|trip organizer)$/i;

export type TravelerCuration = {
  topic: "key people";
  instruction: string;
  subject?: string;
};

/** One optional curation topic about the individual travelers. */
export function travelerCuration(
  profile: Partial<TripProfile>,
  messages: Msg[],
  options: { partySize?: number; roster?: GuestRosterEntry[]; inTrip?: boolean; captain?: boolean } = {},
): TravelerCuration | null {
  if (options.captain === false) return null;
  const size = options.partySize || profile.travelerMix?.travelerCount || profile.attendees?.travelerCount || 0;
  if (size <= 1) return null;
  const engagement = profile.engagement;
  if (engagement && (engagement.score < 2 || engagement.level === "low")) return null;
  if (profile.intakeScope && profile.intakeScope.mode !== "full") return null;
  if (profile.groupProfile?.declined || (profile.skippedCategories?.length || 0) >= 2) return null;

  const last = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  if (/\b(?:skip|no more questions|stop asking|rather not|prefer not to|just build|build it|none of your business)\b/i.test(last)) return null;

  const assistant = messages.filter((m) => m.role === "assistant");
  const nameAsks = assistant.filter((m) => /[?¿]/.test(m.content) && NAME_QUESTION.test(m.content)).length;

  const people = new Map<string, { name: string; details: boolean }>();
  const add = (name: string | undefined, details: boolean) => {
    if (!name || isPlaceholderGuestName(name)) return;
    const k = name.trim().toLowerCase();
    const old = people.get(k);
    people.set(k, { name: name.trim(), details: Boolean(details || old?.details) });
  };
  for (const p of profile.groupProfile?.people || []) {
    if (p.relation && self.test(p.relation)) continue;
    add(p.name, Boolean(p.interests?.length || p.preferences?.interests?.length || p.preferences?.activities?.length || p.notes));
  }
  for (const g of profile.guestRoster || []) {
    if (!g.placeholder && g.claimStatus !== "captain") {
      add(g.name, Boolean(g.interests?.length || g.notes));
      if (g.partnerName) add(g.partnerName, false);
    }
  }
  let expectedOthers = size - 1;
  if (options.roster?.length) {
    people.clear();
    for (const g of options.roster) {
      if (g.claimStatus === "captain") continue;
      if (!g.placeholder) add(g.name, Boolean(g.interests?.length || (g.relationship && profile.groupProfile?.people?.some((p) =>
        p.name?.toLowerCase() === g.name.toLowerCase() && (p.interests.length || p.notes)))));
    }
    expectedOthers = options.roster.filter((g) => g.claimStatus === "captain").length ? size - 1 : size;
  }

  const referred = (name: string) => name;
  if (people.size < expectedOthers && nameAsks < (options.inTrip ? 2 : 1)) {
    if (!options.inTrip || nameAsks === 0 || people.size > 0) {
      return {
        topic: "key people",
        instruction: people.size
          ? "Some travelers are still unnamed. Ask one light, natural question about who else is coming, for example the names of the remaining travelers. Do not ask about several people as a list of questions."
          : "The party size is known but not who the travelers are. Ask one light, natural question to learn the names of the people coming. Conversational, never a form, and optional for building.",
      };
    }
  }

  // After names are known, learn a little about one person at a time.
  const unknown = [...people.values()].find((p) => {
    if (p.details) return false;
    return !assistant.some((m) => /[?¿]/.test(m.content) && m.content.toLowerCase().includes(p.name.toLowerCase()));
  });
  if (!unknown) return null;
  const surprise = profile.groupProfile?.keyPeople?.some((k) => k.surprise && k.person.toLowerCase().includes(unknown.name.toLowerCase()));
  if (options.inTrip) {
    const previous = assistant[assistant.length - 1]?.content || "";
    if (/[?¿]/.test(previous)) return null;
  }
  return {
    topic: "key people",
    subject: referred(unknown.name),
    instruction: "Ask one light, natural question about what " + unknown.name + " enjoys or would like on this trip." +
      (surprise ? " Keep the surprise discreet." : ""),
  };
}
