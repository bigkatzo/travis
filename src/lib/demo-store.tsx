"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { nanoid } from "nanoid";
import type {
  AssistantMessage,
  AssistantPreview,
  DemoStore,
  Expense,
  IntakeQuestion,
  Profile,
  Settlement,
  Trip,
  TripMember,
  TripOption,
  Vote,
  VoteValue,
} from "./types";
import {
  emptyStore,
  seedDemoTrip,
  seedDiscoverOptions,
  sanitizeStore,
  dedupeById,
  COLORS,
} from "./demo-data";
import { extractTripFromText, buildFollowUpQuestions } from "./intake";
import { weightedSplits } from "./finance";
import { hashPin } from "./pin";
import {
  isGuideImportIntent,
  detectGuideTarget,
  scanGuideInput,
  spotsToTripOptions,
} from "./guide-import";
import { generateShareCode } from "./share-code";
import {
  buildTripProject,
  existingShareCodes,
  findTripByShareCode,
  isMadridShareCode,
  MADRID_DEMO,
  type TripProject,
} from "./trip-project";
import { coverForDestination, isPlaceholderCover, MADRID_WEDDING_COVER } from "./trip-covers";

/** Bumped so browsers with the old Cali seed pick up the Madrid wedding demo. */
const STORAGE_KEY = "travis_demo_v2";

type StoreApi = {
  ready: boolean;
  store: DemoStore;
  isDemo: boolean;
  currentUser: Profile | null;
  signInDemo: (name: string, email?: string) => Profile;
  /**
   * Silent local identity for trip-first / taste-first flows.
   * Creates a lightweight "You" profile when unsigned so create + try
   * never hit an auth wall. Does not replace the optional Sign in screen.
   */
  ensureLocalCreator: (displayName?: string) => Profile;
  signOut: () => void;
  myTrips: () => Trip[];
  getTrip: (id: string) => Trip | undefined;
  getTripByShareCode: (code: string) => Trip | undefined;
  getTripProject: (tripId: string) => TripProject | null;
  getMembers: (tripId: string) => TripMember[];
  getOptions: (tripId: string, type?: TripOption["type"]) => TripOption[];
  getVotes: (tripId: string) => Vote[];
  getInvite: (tripId: string) => ReturnType<typeof inviteForTrip>;
  getInviteByToken: (token: string) => { invite: NonNullable<ReturnType<typeof inviteForTrip>>; trip: Trip } | null;
  /** Join via short share code (creates/activates invite under the hood). */
  joinTripByShareCode: (
    code: string,
    memberId: string | "new",
    displayName?: string,
  ) => TripMember;
  createTripFromIntake: (
    raw: string,
    intakeContext?: Record<string, unknown>,
  ) => {
    trip: Trip;
    extracted: ReturnType<typeof extractTripFromText>;
    questions: IntakeQuestion[];
  };
  saveQuizAnswers: (tripId: string, answers: Record<string, string>) => void;
  setTravelers: (
    tripId: string,
    travelers: Array<{
      displayName: string;
      loreDescription?: string;
      role?: string;
      photoUrl?: string;
    }>,
  ) => void;
  setTripCover: (tripId: string, coverImageUrl: string) => void;
  updateTripDetails: (
    tripId: string,
    patch: { name?: string; destination?: string; groupSize?: number },
  ) => void;
  /** Persist / merge Trip Intelligence memories for a trip. */
  saveTripMemories: (
    tripId: string,
    memories: import("@/lib/types").TripAgentMemory[],
    intakeContext?: Record<string, unknown>,
  ) => void;
  getTripMemories: (tripId: string) => import("@/lib/types").TripAgentMemory[];
  updateProfileAvatar: (avatarUrl: string | null) => void;
  finalizeTrip: (tripId: string, opts?: { pin?: string }) => { token: string };
  rotateInvite: (tripId: string) => string;
  setInvitePin: (tripId: string, pin: string | null) => Promise<void>;
  joinTrip: (token: string, memberId: string | "new", displayName?: string) => TripMember;
  castVote: (tripId: string, targetId: string, memberId: string, value: VoteValue) => void;
  addExpense: (
    tripId: string,
    input: {
      description: string;
      category: string;
      amount: number;
      currency: string;
      payerId: string;
      splitMemberIds: string[];
      createdBy: string;
    },
  ) => Expense;
  addSettlement: (
    tripId: string,
    fromMemberId: string,
    toMemberId: string,
    amount: number,
    recordedBy: string,
  ) => Settlement;
  getExpenses: (tripId: string) => Expense[];
  getSettlements: (tripId: string) => Settlement[];
  getAssistantMessages: (tripId: string, memberId: string) => AssistantMessage[];
  sendAssistantMessage: (tripId: string, memberId: string, content: string) => void;
  getMissions: (tripId: string, memberId?: string) => DemoStore["missions"];
  markSplashSeen: () => void;
  ensureSeedTrip: () => void;
  /** Re-read demo store from localStorage (pull-to-refresh). */
  reloadFromStorage: () => void;
};

function inviteForTrip(store: DemoStore, tripId: string) {
  return store.invites.find((i) => i.tripId === tripId && i.active) ?? null;
}

const Ctx = createContext<StoreApi | null>(null);

function loadStore(): DemoStore {
  if (typeof window === "undefined") return emptyStore();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as DemoStore;
    if (!parsed || parsed.version !== 1) return emptyStore();
    return sanitizeStore(parsed);
  } catch {
    return emptyStore();
  }
}

function persist(store: DemoStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeStore(store)));
  } catch {
    /* storage full — ignore in demo */
  }
}

export function DemoStoreProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<DemoStore>(emptyStore);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      setStore(loadStore());
    } catch {
      // Corrupt or blocked storage must not leave every screen waiting on ready.
    }
    setReady(true);
  }, []);

  const update = useCallback((fn: (prev: DemoStore) => DemoStore) => {
    setStore((prev) => {
      const next = fn(prev);
      persist(next);
      return next;
    });
  }, []);

  const currentUser = useMemo(
    () => store.profiles.find((p) => p.id === store.currentUserId) ?? null,
    [store],
  );

  const api = useMemo<StoreApi>(() => {
    return {
      ready,
      store,
      isDemo: true,
      currentUser,

      signInDemo(name, email) {
        const profile: Profile = {
          id: `user_${nanoid(8)}`,
          displayName: name.trim() || "Traveler",
          email,
          homeCurrency: "USD",
          createdAt: new Date().toISOString(),
        };
        update((prev) => ({
          ...prev,
          profiles: [...prev.profiles.filter((p) => p.id !== profile.id), profile],
          currentUserId: profile.id,
        }));
        return profile;
      },

      ensureLocalCreator(displayName) {
        if (store.currentUserId) {
          const existing = store.profiles.find((p) => p.id === store.currentUserId);
          if (existing) return existing;
        }
        const profile: Profile = {
          id: `user_local_${nanoid(8)}`,
          displayName: (displayName || "You").trim() || "You",
          homeCurrency: "USD",
          createdAt: new Date().toISOString(),
        };
        update((prev) => ({
          ...prev,
          profiles: [...prev.profiles.filter((p) => p.id !== profile.id), profile],
          currentUserId: profile.id,
        }));
        return profile;
      },

      signOut() {
        update((prev) => ({ ...prev, currentUserId: null }));
      },

      myTrips() {
        if (!store.currentUserId) return [];
        const memberTripIds = new Set(
          store.members
            .filter((m) => m.userId === store.currentUserId)
            .map((m) => m.tripId),
        );
        return store.trips.filter(
          (t) => t.ownerId === store.currentUserId || memberTripIds.has(t.id),
        );
      },

      getTrip(id) {
        return store.trips.find((t) => t.id === id);
      },

      getTripByShareCode(code) {
        return findTripByShareCode(store.trips, code);
      },

      getTripProject(tripId) {
        return buildTripProject(store, tripId);
      },

      getMembers(tripId) {
        return store.members.filter((m) => m.tripId === tripId);
      },

      getOptions(tripId, type) {
        return store.options.filter(
          (o) => o.tripId === tripId && (!type || o.type === type),
        );
      },

      getVotes(tripId) {
        return store.votes.filter((v) => v.tripId === tripId);
      },

      getInvite(tripId) {
        return inviteForTrip(store, tripId);
      },

      getInviteByToken(token) {
        const invite = store.invites.find((i) => i.token === token && i.active);
        if (!invite) return null;
        const trip = store.trips.find((t) => t.id === invite.tripId);
        if (!trip) return null;
        return { invite, trip };
      },

      createTripFromIntake(raw, intakeContext) {
        const extracted = extractTripFromText(raw);
        const questions = buildFollowUpQuestions(extracted, raw);
        const ctx = intakeContext || {};
        const destination =
          (typeof ctx.destination === "string" && ctx.destination) ||
          extracted.destination;
        const name =
          (typeof ctx.name === "string" && ctx.name) || extracted.name;
        const groupSize =
          (typeof ctx.travelerCount === "number" && ctx.travelerCount) ||
          extracted.groupSize;
        const occasion =
          (typeof ctx.occasion === "string" && ctx.occasion) ||
          extracted.occasion;
        const budgetLevel =
          (typeof ctx.budgetFeel === "string" && ctx.budgetFeel) ||
          extracted.budgetLevel;
        const vibe =
          (Array.isArray(ctx.interests) && ctx.interests.length
            ? (ctx.interests as string[]).slice(0, 4).join(", ")
            : undefined) || extracted.vibe;
        const dateFlexibility =
          typeof ctx.dateFlexibility === "string"
            ? ctx.dateFlexibility
            : extracted.flags?.[0];
        const shareCode = generateShareCode({
          label: destination || name,
          existing: existingShareCodes(store.trips),
        });

        // Trip-first: mint a silent local creator in the same write as the trip
        // so follow-up setTravelers / finalizeTrip see a consistent owner.
        let created: Trip | null = null;
        update((prev) => {
          let ownerId = prev.currentUserId;
          let profiles = prev.profiles;
          if (!ownerId) {
            const profile: Profile = {
              id: `user_local_${nanoid(8)}`,
              displayName: "You",
              homeCurrency: "USD",
              createdAt: new Date().toISOString(),
            };
            profiles = [
              ...prev.profiles.filter((p) => p.id !== profile.id),
              profile,
            ];
            ownerId = profile.id;
          }
          const trip: Trip = {
            id: `trip_${nanoid(8)}`,
            shareCode,
            ownerId,
            name,
            destination,
            occasion,
            honoree: extracted.honoree,
            groupSize,
            budgetLevel,
            vibe,
            dateFlexibility,
            currency: "USD",
            status: "draft",
            intakeRawText: raw,
            extractedJson: {
              ...(extracted as unknown as Record<string, unknown>),
              intakeContext: ctx,
            },
            invitePinEnabled: false,
            invitePinHash: null,
            coverImageUrl: coverForDestination(destination),
            createdAt: new Date().toISOString(),
          };
          created = trip;
          return {
            ...prev,
            profiles,
            currentUserId: ownerId,
            trips: [...prev.trips, trip],
            activity: [
              ...prev.activity,
              {
                id: `act_${nanoid(6)}`,
                tripId: trip.id,
                actorMemberId: undefined,
                type: "trip_drafted",
                payload: { name: trip.name },
                source: "system",
                createdAt: new Date().toISOString(),
              },
            ],
          };
        });
        return { trip: created!, extracted, questions };
      },

      saveQuizAnswers(tripId, answers) {
        update((prev) => ({
          ...prev,
          trips: prev.trips.map((t) =>
            t.id === tripId
              ? {
                  ...t,
                  extractedJson: {
                    ...(t.extractedJson || {}),
                    quizAnswers: answers,
                  },
                }
              : t,
          ),
        }));
      },

      setTripCover(tripId, coverImageUrl) {
        update((prev) => ({
          ...prev,
          trips: prev.trips.map((t) =>
            t.id === tripId ? { ...t, coverImageUrl } : t,
          ),
        }));
      },

      updateTripDetails(tripId, patch) {
        update((prev) => ({
          ...prev,
          trips: prev.trips.map((t) =>
            t.id === tripId
              ? {
                  ...t,
                  ...(patch.name !== undefined ? { name: patch.name } : {}),
                  ...(patch.destination !== undefined
                    ? { destination: patch.destination }
                    : {}),
                  ...(patch.groupSize !== undefined
                    ? { groupSize: patch.groupSize }
                    : {}),
                }
              : t,
          ),
        }));
      },

      getTripMemories(tripId) {
        return (store.agentMemories || []).filter(
          (m) => m.trip_id === tripId && !m.superseded_by,
        );
      },

      saveTripMemories(tripId, memories, intakeContext) {
        update((prev) => {
          const incomingIds = new Set(memories.map((m) => m.id));
          const kept = (prev.agentMemories || []).filter(
            (m) => m.trip_id !== tripId || !incomingIds.has(m.id),
          );
          // Mark prior same-field actives superseded when replacement arrives.
          const nextMemories = [...kept];
          for (const mem of memories) {
            const field = mem.metadata?.intake_field;
            if (typeof field === "string") {
              for (let i = 0; i < nextMemories.length; i++) {
                const row = nextMemories[i];
                if (
                  row.trip_id === tripId &&
                  !row.superseded_by &&
                  row.metadata?.intake_field === field &&
                  row.id !== mem.id
                ) {
                  nextMemories[i] = { ...row, superseded_by: mem.id };
                }
              }
            }
            nextMemories.push(mem);
          }

          return {
            ...prev,
            agentMemories: nextMemories,
            trips: prev.trips.map((t) =>
              t.id === tripId
                ? {
                    ...t,
                    extractedJson: {
                      ...(t.extractedJson || {}),
                      ...(intakeContext
                        ? { intakeContext }
                        : {}),
                      memory: {
                        version: 1,
                        intakeContext:
                          intakeContext ||
                          (t.extractedJson as { intakeContext?: unknown })
                            ?.intakeContext,
                        memories: nextMemories.filter(
                          (m) => m.trip_id === tripId && !m.superseded_by,
                        ),
                        updatedAt: new Date().toISOString(),
                      },
                    },
                  }
                : t,
            ),
          };
        });
      },

      updateProfileAvatar(avatarUrl) {
        if (!store.currentUserId) return;
        update((prev) => ({
          ...prev,
          profiles: prev.profiles.map((p) =>
            p.id === prev.currentUserId
              ? { ...p, avatarUrl: avatarUrl || undefined }
              : p,
          ),
          members: prev.members.map((m) =>
            m.userId === prev.currentUserId
              ? { ...m, photoUrl: avatarUrl || undefined }
              : m,
          ),
        }));
      },

      setTravelers(tripId, travelers) {
        update((prev) => {
          const trip = prev.trips.find((t) => t.id === tripId);
          const captainUserId = prev.currentUserId || trip?.ownerId || null;
          const owner = prev.profiles.find((p) => p.id === captainUserId);
          const targetSize = Math.max(trip?.groupSize || 0, travelers.length, 2);
          const padded = [...travelers];
          while (padded.length < Math.min(targetSize, 12)) {
            padded.push({ displayName: "" });
          }
          const members: TripMember[] = padded.map((t, i) => {
            const named = (t.displayName || "").trim();
            const isOpen = !named || /^P\d+$/i.test(named);
            return {
              id: `mem_${nanoid(8)}`,
              tripId,
              userId: i === 0 ? captainUserId : null,
              slotLabel: `P${i + 1}`,
              displayName: named || `P${i + 1}`,
              loreDescription: t.loreDescription,
              role: t.role,
              photoUrl: t.photoUrl,
              isLeader: i === 0,
              // Open seats stay unjoined so invitees can claim them.
              joinedAt: i === 0 ? new Date().toISOString() : isOpen && i > 0 ? null : null,
              color: COLORS[i % COLORS.length],
            };
          });
          if (
            owner &&
            members[0] &&
            (!members[0].displayName || /^P\d+$/i.test(members[0].displayName))
          ) {
            members[0].displayName = owner.displayName;
          }
          return {
            ...prev,
            members: [
              ...prev.members.filter((m) => m.tripId !== tripId),
              ...members,
            ],
            trips: prev.trips.map((t) =>
              t.id === tripId
                ? { ...t, groupSize: Math.max(t.groupSize, members.length) }
                : t,
            ),
          };
        });
      },

      finalizeTrip(tripId, opts) {
        const token = nanoid(12);
        update((prev) => {
          const trip = prev.trips.find((t) => t.id === tripId);
          const leader = prev.members.find((m) => m.tripId === tripId && m.isLeader);
          const hasOptions = prev.options.some((o) => o.tripId === tripId);
          const starter = hasOptions
            ? []
            : seedDiscoverOptions(tripId, trip?.destination, leader?.id);
          const trips = prev.trips.map((t) =>
            t.id === tripId ? { ...t, status: "planning" as const } : t,
          );
          const createdBy =
            prev.currentUserId || trip?.ownerId || leader?.userId || "user_local";
          const invites = [
            ...prev.invites.map((i) =>
              i.tripId === tripId ? { ...i, active: false } : i,
            ),
            {
              id: `inv_${nanoid(8)}`,
              tripId,
              token,
              createdBy,
              uses: 0,
              active: true,
            },
          ];
          return {
            ...prev,
            trips,
            invites,
            options: dedupeById([...prev.options, ...starter]),
          };
        });
        if (opts?.pin) {
          void hashPin(opts.pin).then((h) => {
            update((prev) => ({
              ...prev,
              trips: prev.trips.map((t) =>
                t.id === tripId
                  ? { ...t, invitePinEnabled: true, invitePinHash: h }
                  : t,
              ),
            }));
          });
        }
        return { token };
      },

      rotateInvite(tripId) {
        const token = nanoid(12);
        update((prev) => {
          const trip = prev.trips.find((t) => t.id === tripId);
          const createdBy =
            prev.currentUserId || trip?.ownerId || "user_local";
          return {
            ...prev,
            invites: [
              ...prev.invites.map((i) =>
                i.tripId === tripId ? { ...i, active: false } : i,
              ),
              {
                id: `inv_${nanoid(8)}`,
                tripId,
                token,
                createdBy,
                uses: 0,
                active: true,
              },
            ],
          };
        });
        return token;
      },

      async setInvitePin(tripId, pin) {
        if (!pin) {
          update((prev) => ({
            ...prev,
            trips: prev.trips.map((t) =>
              t.id === tripId
                ? { ...t, invitePinEnabled: false, invitePinHash: null }
                : t,
            ),
          }));
          return;
        }
        const h = await hashPin(pin);
        update((prev) => ({
          ...prev,
          trips: prev.trips.map((t) =>
            t.id === tripId
              ? { ...t, invitePinEnabled: true, invitePinHash: h }
              : t,
          ),
        }));
      },

      joinTrip(token, memberId, displayName) {
        const found = store.invites.find((i) => i.token === token && i.active);
        if (!found) throw new Error("Invite not found");
        const tripId = found.tripId;
        let joined: TripMember;

        if (memberId === "new") {
          const idx = store.members.filter((m) => m.tripId === tripId).length;
          joined = {
            id: `mem_${nanoid(8)}`,
            tripId,
            userId: store.currentUserId,
            slotLabel: `P${idx + 1}`,
            displayName: displayName || currentUser?.displayName || "Traveler",
            isLeader: false,
            joinedAt: new Date().toISOString(),
            color: COLORS[idx % COLORS.length],
            partySize: 1,
          };
          update((prev) => ({
            ...prev,
            members: [...prev.members, joined],
            invites: prev.invites.map((i) =>
              i.id === found.id ? { ...i, uses: i.uses + 1 } : i,
            ),
          }));
        } else {
          joined = store.members.find((m) => m.id === memberId)!;
          update((prev) => ({
            ...prev,
            members: prev.members.map((m) =>
              m.id === memberId
                ? {
                    ...m,
                    userId: prev.currentUserId,
                    joinedAt: new Date().toISOString(),
                    displayName: displayName || m.displayName,
                  }
                : m,
            ),
            invites: prev.invites.map((i) =>
              i.id === found.id ? { ...i, uses: i.uses + 1 } : i,
            ),
          }));
        }
        return joined;
      },

      joinTripByShareCode(code, memberId, displayName) {
        const trip = findTripByShareCode(store.trips, code);
        if (!trip && isMadridShareCode(code)) {
          // Seed + join in one write so signed-out / first-visit Madrid joins work.
          const SEED_OWNER_ID = "user_demo_seed";
          const owner =
            store.profiles.find((p) => p.id === store.currentUserId) ||
            store.profiles.find((p) => p.id === SEED_OWNER_ID) ||
            ({
              id: SEED_OWNER_ID,
              displayName: "Arik",
              homeCurrency: "USD",
              createdAt: new Date().toISOString(),
            } satisfies Profile);

          let joined: TripMember | null = null;
          update((prev) => {
            let next = prev;
            if (!prev.trips.some((t) => t.id === MADRID_DEMO.id || t.id === "trip_demo_madrid")) {
              const profiles = prev.profiles.some((p) => p.id === owner.id)
                ? prev.profiles
                : [...prev.profiles, owner];
              const seed = seedDemoTrip(owner);
              next = {
                ...prev,
                profiles,
                trips: [...prev.trips, ...(seed.trips || [])],
                members: [...prev.members, ...(seed.members || [])],
                invites: [...prev.invites, ...(seed.invites || [])],
                options: [...prev.options, ...(seed.options || [])],
                votes: [...prev.votes, ...(seed.votes || [])],
                notes: [...prev.notes, ...(seed.notes || [])],
                expenses: [...prev.expenses, ...(seed.expenses || [])],
                missions: [...prev.missions, ...(seed.missions || [])],
                assistantMessages: [
                  ...prev.assistantMessages,
                  ...(seed.assistantMessages || []),
                ],
                activity: [...prev.activity, ...(seed.activity || [])],
              };
            }

            const seededTrip = findTripByShareCode(next.trips, code);
            if (!seededTrip) return sanitizeStore(next);

            const existingInvite = inviteForTrip(next, seededTrip.id);
            const token = existingInvite?.token || nanoid(12);
            const tripId = seededTrip.id;
            const label =
              displayName ||
              currentUser?.displayName ||
              "Traveler";

            // If the signed-in user became captain via seed, treat as already joined.
            const already = next.members.find(
              (m) => m.tripId === tripId && m.userId && m.userId === next.currentUserId,
            );
            if (already && next.currentUserId) {
              joined = already;
              return sanitizeStore(next);
            }

            let invites = next.invites;
            if (!existingInvite) {
              invites = [
                ...next.invites.map((i) =>
                  i.tripId === tripId ? { ...i, active: false } : i,
                ),
                {
                  id: `inv_${nanoid(8)}`,
                  tripId,
                  token,
                  createdBy: next.currentUserId || seededTrip.ownerId,
                  uses: 1,
                  active: true,
                },
              ];
            } else {
              invites = next.invites.map((i) =>
                i.id === existingInvite.id ? { ...i, uses: i.uses + 1 } : i,
              );
            }

            if (memberId === "new") {
              const idx = next.members.filter((m) => m.tripId === tripId).length;
              joined = {
                id: `mem_${nanoid(8)}`,
                tripId,
                userId: next.currentUserId,
                slotLabel: `P${idx + 1}`,
                displayName: label,
                isLeader: false,
                joinedAt: new Date().toISOString(),
                color: COLORS[idx % COLORS.length],
                partySize: 1,
              };
              return sanitizeStore({
                ...next,
                members: [...next.members, joined],
                invites,
              });
            }

            const seat = next.members.find((m) => m.id === memberId);
            if (!seat) return sanitizeStore(next);
            joined = {
              ...seat,
              userId: next.currentUserId,
              joinedAt: new Date().toISOString(),
              displayName: displayName || seat.displayName,
            };
            return sanitizeStore({
              ...next,
              members: next.members.map((m) => (m.id === memberId ? joined! : m)),
              invites,
            });
          });

          if (!joined) throw new Error("Could not join Madrid trip");
          return joined;
        }
        if (!trip) {
          throw new Error("Trip code not found on this device");
        }

        const existingInvite = inviteForTrip(store, trip.id);
        const token = existingInvite?.token || nanoid(12);
        const tripId = trip.id;
        let joined: TripMember;

        if (memberId === "new") {
          const idx = store.members.filter((m) => m.tripId === tripId).length;
          joined = {
            id: `mem_${nanoid(8)}`,
            tripId,
            userId: store.currentUserId,
            slotLabel: `P${idx + 1}`,
            displayName: displayName || currentUser?.displayName || "Traveler",
            isLeader: false,
            joinedAt: new Date().toISOString(),
            color: COLORS[idx % COLORS.length],
            partySize: 1,
          };
        } else {
          joined = store.members.find((m) => m.id === memberId)!;
          if (!joined) throw new Error("Seat not found");
        }

        update((prev) => {
          let invites = prev.invites;
          if (!existingInvite) {
            invites = [
              ...prev.invites.map((i) =>
                i.tripId === tripId ? { ...i, active: false } : i,
              ),
              {
                id: `inv_${nanoid(8)}`,
                tripId,
                token,
                createdBy: prev.currentUserId || trip.ownerId,
                uses: 1,
                active: true,
              },
            ];
          } else {
            invites = prev.invites.map((i) =>
              i.id === existingInvite.id ? { ...i, uses: i.uses + 1 } : i,
            );
          }

          const members =
            memberId === "new"
              ? [...prev.members, joined]
              : prev.members.map((m) =>
                  m.id === memberId
                    ? {
                        ...m,
                        userId: prev.currentUserId,
                        joinedAt: new Date().toISOString(),
                        displayName: displayName || m.displayName,
                      }
                    : m,
                );

          return { ...prev, members, invites };
        });

        return joined;
      },

      castVote(tripId, targetId, memberId, value) {
        update((prev) => {
          const existing = prev.votes.find(
            (v) =>
              v.tripId === tripId &&
              v.targetId === targetId &&
              v.memberId === memberId,
          );
          const vote: Vote = {
            id: existing?.id || `vote_${nanoid(8)}`,
            tripId,
            targetType: "option",
            targetId,
            memberId,
            value,
            updatedAt: new Date().toISOString(),
          };
          const votes = existing
            ? prev.votes.map((v) => (v.id === existing.id ? vote : v))
            : [...prev.votes, vote];
          return { ...prev, votes };
        });
      },

      addExpense(tripId, input) {
        const amountMinor = Math.round(input.amount * 100);
        const tripMembers = store.members.filter((m) => m.tripId === tripId);
        const splits = weightedSplits(
          input.splitMemberIds.map((memberId) => ({
            memberId,
            weight: Math.max(
              1,
              tripMembers.find((m) => m.id === memberId)?.partySize ?? 1,
            ),
          })),
          amountMinor,
        );
        const expense: Expense = {
          id: `exp_${nanoid(8)}`,
          tripId,
          description: input.description,
          category: input.category,
          amountMinor,
          currency: input.currency,
          fxRateToTripCurrency: 1,
          tripAmountMinor: amountMinor,
          expenseDate: new Date().toISOString().slice(0, 10),
          splitMethod: "equal",
          payers: [{ memberId: input.payerId, paidMinor: amountMinor }],
          splits,
          createdBy: input.createdBy,
          createdAt: new Date().toISOString(),
        };
        update((prev) => ({ ...prev, expenses: [...prev.expenses, expense] }));
        return expense;
      },

      addSettlement(tripId, fromMemberId, toMemberId, amount, recordedBy) {
        const settlement: Settlement = {
          id: `set_${nanoid(8)}`,
          tripId,
          fromMemberId,
          toMemberId,
          amountMinor: Math.round(amount * 100),
          currency: store.trips.find((t) => t.id === tripId)?.currency || "USD",
          settledAt: new Date().toISOString(),
          recordedBy,
        };
        update((prev) => ({
          ...prev,
          settlements: [...prev.settlements, settlement],
        }));
        return settlement;
      },

      getExpenses(tripId) {
        return store.expenses.filter((e) => e.tripId === tripId);
      },

      getSettlements(tripId) {
        return store.settlements.filter((s) => s.tripId === tripId);
      },

      getAssistantMessages(tripId, memberId) {
        return store.assistantMessages.filter(
          (m) => m.tripId === tripId && m.memberId === memberId,
        );
      },

      sendAssistantMessage(tripId, memberId, content) {
        const userMsg: AssistantMessage = {
          id: `am_${nanoid(8)}`,
          tripId,
          memberId,
          role: "user",
          content,
          createdAt: new Date().toISOString(),
        };
        const tripOptions = store.options.filter((o) => o.tripId === tripId);
        const tripVotes = store.votes.filter((v) => v.tripId === tripId);
        const reply = craftAssistantReply(content, tripOptions, tripVotes, tripId);
        const assistantMsg: AssistantMessage = {
          id: `am_${nanoid(8)}`,
          tripId,
          memberId,
          role: "assistant",
          content: reply.text,
          createdAt: new Date().toISOString(),
          ...(reply.previews?.length ? { previews: reply.previews } : {}),
        };
        update((prev) => {
          let preferences = prev.preferences;
          if (reply.preference) {
            preferences = [
              ...preferences,
              {
                id: `pref_${nanoid(8)}`,
                tripId,
                memberId,
                ...reply.preference,
                source: "assistant" as const,
              },
            ];
          }
          const nextOptions = reply.newOptions?.length
            ? [...prev.options, ...reply.newOptions]
            : prev.options;
          return {
            ...prev,
            options: nextOptions,
            assistantMessages: [...prev.assistantMessages, userMsg, assistantMsg],
            preferences,
          };
        });
      },

      getMissions(tripId, memberId) {
        return store.missions.filter(
          (m) => m.tripId === tripId && (!memberId || m.memberId === memberId),
        );
      },

      markSplashSeen() {
        update((prev) => ({
          ...prev,
          splashSeenAt: new Date().toISOString(),
        }));
      },

      reloadFromStorage() {
        setStore(loadStore());
      },

      ensureSeedTrip() {
        // Signed-in users seed as captain. Signed-out guests get a stable seed
        // owner so /t join can still offer Madrid seats without a mandatory auth gate.
        const SEED_OWNER_ID = "user_demo_seed";
        let owner = store.profiles.find((p) => p.id === store.currentUserId);
        if (!owner) {
          owner =
            store.profiles.find((p) => p.id === SEED_OWNER_ID) ||
            ({
              id: SEED_OWNER_ID,
              displayName: "Arik",
              homeCurrency: "USD",
              createdAt: new Date().toISOString(),
            } satisfies Profile);
        }
        // Already seeded — do not call update. Returning a new object from
        // sanitizeStore(prev) would re-render forever: this method lives in a
        // store-dependent memo, and AppHome's useEffect depends on it, which
        // starves Next.js soft navigation (Link / router.push never commit).
        const madrid = store.trips.find(
          (t) => t.id === MADRID_DEMO.id || t.id === "trip_demo_madrid" || t.id === MADRID_DEMO.planTripId,
        );
        if (madrid) {
          // Patch legacy placeholder covers without re-seeding; force canonical id.
          if (isPlaceholderCover(madrid.coverImageUrl) || madrid.id !== MADRID_DEMO.id) {
            update((prev) =>
              sanitizeStore({
                ...prev,
                trips: prev.trips.map((t) =>
                  t.id === madrid.id
                    ? { ...t, id: MADRID_DEMO.id, coverImageUrl: isPlaceholderCover(t.coverImageUrl) ? MADRID_WEDDING_COVER : t.coverImageUrl }
                    : t,
                ),
              }),
            );
          }
          return;
        }
        // Functional update so Strict Mode double-invoke cannot double-seed.
        update((prev) => {
          if (prev.trips.some((t) => t.id === MADRID_DEMO.id || t.id === "trip_demo_madrid")) {
            return sanitizeStore(prev);
          }
          const profiles = prev.profiles.some((p) => p.id === owner!.id)
            ? prev.profiles
            : [...prev.profiles, owner!];
          const seed = seedDemoTrip(owner!);
          return sanitizeStore({
            ...prev,
            profiles,
            trips: [...prev.trips, ...(seed.trips || [])],
            members: [...prev.members, ...(seed.members || [])],
            invites: [...prev.invites, ...(seed.invites || [])],
            options: [...prev.options, ...(seed.options || [])],
            votes: [...prev.votes, ...(seed.votes || [])],
            notes: [...prev.notes, ...(seed.notes || [])],
            expenses: [...prev.expenses, ...(seed.expenses || [])],
            missions: [...prev.missions, ...(seed.missions || [])],
            assistantMessages: [
              ...prev.assistantMessages,
              ...(seed.assistantMessages || []),
            ],
            activity: [...prev.activity, ...(seed.activity || [])],
          });
        });
      },
    };
  }, [store, ready, currentUser, update]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useDemoStore() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useDemoStore must be used within DemoStoreProvider");
  return ctx;
}

function previewFromOption(opt: TripOption, votes: Vote[]): AssistantPreview {
  const yes = votes.filter((v) => v.targetId === opt.id && v.value === "yes").length;
  const tag =
    opt.type === "flight" && /nonstop/i.test(opt.subtitle || "")
      ? "Nonstop"
      : opt.type === "stay" && yes > 0
        ? `${yes} yes`
        : undefined;
  return {
    optionId: opt.id,
    kind: opt.type,
    title: opt.title,
    subtitle: opt.subtitle,
    tag,
    priceAmount: opt.priceAmount,
    priceCurrency: opt.priceCurrency,
    imageUrl: opt.imageUrl,
  };
}

function pickPreviewKind(content: string): TripOption["type"] | null {
  const q = content.toLowerCase();
  if (/flight|nonstop|cheap/.test(q) && !/stay|hotel/.test(q)) return "flight";
  if (/stay|hotel|chueca|airbnb/.test(q)) return "stay";
  if (/food|restaurant|eat|dinner/.test(q)) return "restaurant";
  if (/activit|do next|museum/.test(q)) return "activity";
  return null;
}

function craftAssistantReply(
  content: string,
  options: TripOption[] = [],
  votes: Vote[] = [],
  tripId = "",
): {
  text: string;
  previews?: AssistantPreview[];
  newOptions?: TripOption[];
  preference?: {
    kind: "must" | "preference" | "dealbreaker";
    category: string;
    value: string;
    strength: "hard" | "soft";
    visibility: "group" | "anonymous_group" | "private";
  };
} {
  const lower = content.toLowerCase();
  if (isGuideImportIntent(content)) {
    const target = detectGuideTarget(content);
    const scan = scanGuideInput(content, { target });
    if (scan.needsInput) {
      return {
        text: "Paste an Instagram, TikTok, blog, or Maps list URL and I'll scan spots into Activities or Stays. Try “add these to the list https://www.instagram.com/madridfoodies/”.",
      };
    }
    const created = spotsToTripOptions(tripId, scan.spots, scan.target);
    const where = scan.target === "stays" ? "Stays" : "Activities";
    return {
      text: `Added ${created.length} picks to ${where} · ${scan.badge}. They're live in Discover with a From guides source badge.`,
      newOptions: created,
      previews: created.map((o) => ({
        optionId: o.id,
        kind: o.type,
        title: o.title,
        subtitle: o.subtitle,
        tag: scan.badge,
        imageUrl: o.imageUrl,
      })),
    };
  }
  if (/saturday|no travel|can't fly|cannot fly/.test(lower)) {
    return {
      text: "Got it. I'll mark that as a hard no for you. Want me to tell the group anonymously (\"1 traveler can't travel that day\"), or keep it private?",
      preference: {
        kind: "dealbreaker",
        category: "dates",
        value: content,
        strength: "hard",
        visibility: "anonymous_group",
      },
    };
  }
  if (/vegan|vegetarian|gluten|allerg/.test(lower)) {
    return {
      text: "Noted. I'll bias restaurant picks toward that. Shared with the group as an anonymized food constraint unless you say otherwise.",
      preference: {
        kind: "preference",
        category: "food",
        value: content,
        strength: "soft",
        visibility: "anonymous_group",
      },
    };
  }
  if (/hostel|hotel|airbnb/.test(lower)) {
    return {
      text: "Stay preference locked in. I'll weigh options that match when you browse Discover.",
      preference: {
        kind: "preference",
        category: "stays",
        value: content,
        strength: "soft",
        visibility: "group",
      },
    };
  }
  const kind = pickPreviewKind(content);
  if (kind) {
    const matches = options
      .filter((o) => o.type === kind)
      .slice()
      .sort((a, b) => (a.priceAmount ?? Infinity) - (b.priceAmount ?? Infinity))
      .slice(0, 3);
    if (matches.length) {
      const intro =
        kind === "flight"
          ? "Cheapest flights"
          : kind === "stay"
            ? "Stay picks"
            : kind === "restaurant"
              ? "Food picks"
              : "Things to do";
      return {
        text: intro,
        previews: matches.map((o) => previewFromOption(o, votes)),
      };
    }
  }
  return {
    text: "I'm on it. In demo mode I can save preferences and talk through the plan. Connect an AI model key later for live search. Anything else for your trip?",
  };
}
