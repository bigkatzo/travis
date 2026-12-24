import type {
  DemoStore,
  Profile,
  Trip,
  TripMember,
  TripOption,
  Invite,
  Expense,
  Mission,
  AssistantMessage,
} from "./types";

const COLORS = ["#19C76B", "#65B8F5", "#A58BF6", "#FF9B62", "#FFDA55", "#073B30", "#E85D75", "#2BBBAD"];

export function emptyStore(): DemoStore {
  return {
    version: 1,
    mode: "demo",
    currentUserId: null,
    profiles: [],
    trips: [],
    members: [],
    invites: [],
    options: [],
    votes: [],
    notes: [],
    preferences: [],
    assistantMessages: [],
    expenses: [],
    settlements: [],
    missions: [],
    activity: [],
  };
}

/** Starter Discover options so a newly finalized trip is never empty. */
export function seedDiscoverOptions(
  tripId: string,
  destination: string | undefined,
  addedBy?: string,
): TripOption[] {
  const now = new Date().toISOString();
  const dest = destination?.trim() || "your destination";
  const short = dest.split(",")[0]?.trim() || dest;
  return [
    {
      id: `opt_${tripId}_flight_1`,
      tripId,
      type: "flight",
      provider: "demo",
      title: `Home → ${short} · morning`,
      subtitle: "Nonstop · soft bag ok",
      priceAmount: 289,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { depart: "08:15" },
      fetchedAt: now,
      addedBy,
    },
    {
      id: `opt_${tripId}_flight_2`,
      tripId,
      type: "flight",
      provider: "demo",
      title: `Home → ${short} · red-eye`,
      subtitle: "1 stop · land early · cheaper",
      priceAmount: 219,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { depart: "22:40" },
      fetchedAt: now,
      addedBy,
    },
    {
      id: `opt_${tripId}_stay_1`,
      tripId,
      type: "stay",
      provider: "demo",
      title: `Casa · ${short}`,
      subtitle: "Whole place · rooftop · group-friendly",
      priceAmount: 640,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 3 },
      fetchedAt: now,
      addedBy,
    },
    {
      id: `opt_${tripId}_stay_2`,
      tripId,
      type: "stay",
      provider: "demo",
      title: `Hotel · ${short} Centro`,
      subtitle: "4★ · breakfast · walkable nights",
      priceAmount: 98,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { nights: 3 },
      fetchedAt: now,
      addedBy,
    },
    {
      id: `opt_${tripId}_place_1`,
      tripId,
      type: "restaurant",
      provider: "demo",
      title: `Signature dinner · ${short}`,
      subtitle: "Must-do · reservation recommended",
      priceAmount: 45,
      priceCurrency: "USD",
      pricePerPerson: true,
      fetchedAt: now,
      addedBy,
    },
    {
      id: `opt_${tripId}_act_1`,
      tripId,
      type: "activity",
      provider: "demo",
      title: `Night out · ${short}`,
      subtitle: "Live music · zero judgment",
      priceAmount: 0,
      priceCurrency: "USD",
      fetchedAt: now,
      addedBy,
    },
  ];
}

/** Deduplicate array items by id (keeps first). Fixes Strict Mode double-seed. */
export function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function sanitizeStore(store: DemoStore): DemoStore {
  return {
    ...store,
    trips: dedupeById(store.trips),
    members: dedupeById(store.members),
    invites: dedupeById(store.invites),
    options: dedupeById(store.options),
    votes: dedupeById(store.votes),
    notes: dedupeById(store.notes),
    preferences: dedupeById(store.preferences),
    assistantMessages: dedupeById(store.assistantMessages),
    expenses: dedupeById(store.expenses),
    settlements: dedupeById(store.settlements),
    missions: dedupeById(store.missions),
    activity: dedupeById(store.activity),
  };
}

/** Seed a sample bachelor trip so reviewers can explore planning/finance immediately. */
export function seedDemoTrip(owner: Profile): Partial<DemoStore> {
  const tripId = "trip_demo_cali";
  const inviteToken = "demo-invite-cali";
  const now = new Date().toISOString();

  const trip: Trip = {
    id: tripId,
    ownerId: owner.id,
    name: "Eitan's Bachelor in Cali 2027",
    destination: "Cali, Colombia",
    occasion: "bachelor party",
    honoree: "Eitan",
    startDate: "2027-03-06",
    endDate: "2027-03-09",
    groupSize: 8,
    budgetLevel: "minimize",
    vibe: "party / wild",
    currency: "USD",
    status: "planning",
    coverImageUrl: "/brand/social/og-image.svg",
    intakeRawText:
      "We are going to Cali for a bachelor party of our friend Eitan in March, all men - we are 8, we want to party. We must hit Andres Carne de Res. Friend's birthday on the 9th. 3-4 days. spend the least possible, saving for the party.",
    extractedJson: {
      destination: "Cali, Colombia",
      occasion: "bachelor party",
      honoree: "Eitan",
    },
    invitePinEnabled: false,
    invitePinHash: null,
    createdAt: now,
  };

  const names = [
    { name: owner.displayName, lore: "Trip captain. Keeps the crew on the same wavelength.", role: "Leader", leader: true },
    { name: "Eitan", lore: "The bachelor. Birthday on the 9th — cake is non-negotiable.", role: "Honoree", leader: false },
    { name: "Alan", lore: "Party guy. Knows every rooftop before we land.", role: "Vibe", leader: false },
    { name: "Noah", lore: "Finance guy. Best deals, fair splits, zero drama.", role: "Tab keeper", leader: false },
    { name: "Diego", lore: "Local connector. Speaks the city.", role: "Guide", leader: false },
    { name: "Sam", lore: "Playlist + snacks. Never misses a flight.", role: "Logistics", leader: false },
  ];

  const members: TripMember[] = names.map((n, i) => ({
    id: `mem_${tripId}_${i + 1}`,
    tripId,
    userId: i === 0 ? owner.id : null,
    slotLabel: `P${i + 1}`,
    displayName: n.name,
    loreDescription: n.lore,
    role: n.role,
    photoUrl: undefined,
    isLeader: n.leader,
    joinedAt: i === 0 ? now : null,
    color: COLORS[i % COLORS.length],
  }));

  const invite: Invite = {
    id: "inv_demo_cali",
    tripId,
    token: inviteToken,
    createdBy: owner.id,
    uses: 0,
    active: true,
  };

  const options: TripOption[] = [
    {
      id: "opt_flight_1",
      tripId,
      type: "flight",
      provider: "demo",
      title: "MEX → CLO · morning",
      subtitle: "Nonstop · 5h 10m · soft bag ok",
      priceAmount: 289,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "Avianca", depart: "08:15", arrive: "14:25" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "opt_flight_2",
      tripId,
      type: "flight",
      provider: "demo",
      title: "MEX → CLO · red-eye",
      subtitle: "1 stop BOG · cheaper · land early",
      priceAmount: 219,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "LATAM", depart: "22:40", arrive: "06:55+1" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "opt_stay_1",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Casa Granada · Granada",
      subtitle: "Whole house · 8 beds · rooftop",
      priceAmount: 640,
      priceCurrency: "USD",
      pricePerPerson: false,
      imageUrl: undefined,
      dataJson: { nights: 3, area: "Granada" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "opt_stay_2",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Hotel MS · Centro",
      subtitle: "4★ · breakfast · walkable nightlife",
      priceAmount: 98,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { nights: 3, area: "Centro" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "opt_place_1",
      tripId,
      type: "restaurant",
      provider: "demo",
      title: "Andrés Carne de Res",
      subtitle: "Must-do · party restaurant · Chía vibes in Cali energy",
      priceAmount: 45,
      priceCurrency: "USD",
      pricePerPerson: true,
      addedBy: members[0].id,
    },
    {
      id: "opt_act_1",
      tripId,
      type: "activity",
      provider: "demo",
      title: "Salsa night · La Topa Tolondra",
      subtitle: "Live band · learn a few steps · zero judgment",
      priceAmount: 0,
      priceCurrency: "USD",
      addedBy: members[2].id,
    },
  ];

  const expenses: Expense[] = [
    {
      id: "exp_1",
      tripId,
      description: "Airbnb deposit",
      category: "stay",
      amountMinor: 32000,
      currency: "USD",
      fxRateToTripCurrency: 1,
      tripAmountMinor: 32000,
      expenseDate: now.slice(0, 10),
      splitMethod: "equal",
      payers: [{ memberId: members[0].id, paidMinor: 32000 }],
      splits: members.slice(0, 4).map((m) => ({
        memberId: m.id,
        owedMinor: 8000,
      })),
      createdBy: members[0].id,
      createdAt: now,
    },
    {
      id: "exp_2",
      tripId,
      description: "Welcome dinner",
      category: "food",
      amountMinor: 18000,
      currency: "USD",
      fxRateToTripCurrency: 1,
      tripAmountMinor: 18000,
      expenseDate: now.slice(0, 10),
      splitMethod: "equal",
      payers: [{ memberId: members[3].id, paidMinor: 18000 }],
      splits: members.slice(0, 6).map((m) => ({
        memberId: m.id,
        owedMinor: 3000,
      })),
      createdBy: members[3].id,
      createdAt: now,
    },
  ];

  const missions: Mission[] = members.flatMap((m) => [
    {
      id: `mis_${m.id}_claim`,
      tripId,
      memberId: m.id,
      type: "claim_seat",
      label: "Claim your seat",
      status: m.joinedAt ? "done" : "open",
      points: 10,
    },
    {
      id: `mis_${m.id}_vote`,
      tripId,
      memberId: m.id,
      type: "vote_stays",
      label: "Vote on 3 stays",
      status: "open",
      points: 15,
    },
    {
      id: `mis_${m.id}_hardno`,
      tripId,
      memberId: m.id,
      type: "hard_nos",
      label: "Drop your hard no's",
      status: "open",
      points: 10,
    },
  ]);

  const assistantMessages: AssistantMessage[] = [
    {
      id: "am_1",
      tripId,
      memberId: members[0].id,
      role: "assistant",
      content:
        "Hey — I'm Travis, your travel sidekick on this trip. Tell me hard no's, must-dos, or ask me to dig up options. I won't change anything shared without checking first.",
      createdAt: now,
    },
  ];

  return {
    trips: [trip],
    members,
    invites: [invite],
    options,
    expenses,
    missions,
    assistantMessages,
    activity: [
      {
        id: "act_1",
        tripId,
        actorMemberId: members[0].id,
        type: "trip_created",
        payload: { name: trip.name },
        source: "system",
        createdAt: now,
      },
    ],
  };
}

export { COLORS };
