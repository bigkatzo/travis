import type { TripProfile } from "@/lib/ai/trip-profile";
import { emptyTravelerMix } from "@/lib/ai/traveler-mix";

/** Drop party details that the traveler has neither stated nor confirmed. */
export function withoutUnconfirmedParty(profile: TripProfile, partySize?: number): TripProfile {
  if (partySize) {
    if (partySize > 1 && profile.groupProfile?.relationship && /\bsolo\b/i.test(profile.groupProfile.relationship)) {
      const { relationship: _relationship, ...groupProfile } = profile.groupProfile;
      void _relationship;
      return { ...profile, groupProfile };
    }
    return profile;
  }
  const a = profile.attendees || { childrenAges: [] };
  const hasParty = Boolean(
    a.travelerCount || a.adults || a.couples || a.solos || a.shared ||
    profile.travelerMix?.travelerCount || profile.travelerMix?.couples ||
    profile.travelerMix?.solos || profile.travelerMix?.shared ||
    profile.audience === "solo" ||
    /\bsolo\b/i.test(profile.groupProfile?.relationship || ""),
  );
  if (!hasParty) return profile;
  return { ...profile, ...unknownPartyFields(profile) } as TripProfile;
}

export function unknownPartyFields(profile: TripProfile): Partial<TripProfile> {
  const a = profile.attendees || { childrenAges: [] };
  const fields: Partial<TripProfile> = {
    attendees: {
      childrenAges: a.childrenAges || [],
      ...(a.notes ? { notes: a.notes } : {}),
    },
    ...(profile.travelerMix ? { travelerMix: emptyTravelerMix() } : {}),
  };
  if (profile.audience === "solo") fields.audience = undefined;
  if (profile.groupProfile?.relationship && /\bsolo\b/i.test(profile.groupProfile.relationship)) {
    const { relationship: _relationship, ...groupProfile } = profile.groupProfile;
    void _relationship;
    fields.groupProfile = groupProfile;
  }
  return fields;
}
