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
  Vote,
  Note,
} from "./types";
import { MADRID_SHARE_CODE } from "./share-code";
import { backfillTripShareCodes } from "./trip-project";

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
  const trips = dedupeById(store.trips).map((t) => {
    const url = t.coverImageUrl || "";
    const isPlaceholder =
      !url || url.includes("og-image") || url.endsWith(".svg") || url.includes("voyager");
    if (!isPlaceholder) return t;
    if (t.id === "trip_demo_madrid" || /madrid/i.test(t.destination || "")) {
      return { ...t, coverImageUrl: "/images/trips/madrid-wedding-cover.jpg" };
    }
    return {
      ...t,
      coverImageUrl: "/images/trips/destination-plaza.jpg",
    };
  });
  return {
    ...store,
    trips: backfillTripShareCodes(trips),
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

/** Seed Rafa & Maia Madrid wedding demo so reviewers can explore every Travis feature. */
export function seedDemoTrip(owner: Profile): Partial<DemoStore> {
  const tripId = "trip_demo_madrid";
  const inviteToken = "demo-invite-madrid";
  const now = new Date().toISOString();

  const trip: Trip = {
    id: tripId,
    shareCode: MADRID_SHARE_CODE,
    ownerId: owner.id,
    name: "Rafa & Maia · Madrid Wedding",
    destination: "Madrid, Spain",
    occasion: "wedding",
    honoree: "Rafa & Maia",
    startDate: "2027-05-25",
    endDate: "2027-06-01",
    groupSize: 7,
    budgetLevel: "balanced",
    vibe: "wedding weekend · Madrid & Toledo",
    currency: "EUR",
    status: "planning",
    coverImageUrl: "/images/trips/madrid-wedding-cover.jpg",
    intakeRawText:
      "Family trip to Madrid for Rafa and Maia's wedding at Castillo de Viñuelas, late May 2027. Seven of us: Arik, Batya, Adina, Eitan & Gabi, Noy & Sebas. Need flights TLV–MAD, stays near Chamberí / Malasaña, Toledo day trip, and group dinners.",
    extractedJson: {
      destination: "Madrid, Spain",
      occasion: "wedding",
      honoree: "Rafa & Maia",
    },
    invitePinEnabled: false,
    invitePinHash: null,
    createdAt: now,
  };

  const names = [
    {
      name: owner.displayName || "Arik",
      lore: "Keeps flights, stays, and votes moving.",
      role: "Captain",
      leader: true,
      photoUrl: "/plan/avatars/arik.jpg",
      profileKey: "Arik",
    },
    {
      name: "Batya",
      lore: "Shared-room traveler. Strong opinions on Chamberí.",
      role: "Stays",
      leader: false,
      photoUrl: "/plan/avatars/batya.jpg",
      profileKey: "Batya",
      joined: true,
    },
    {
      name: "Adina",
      lore: "Shared with Batya. Still picking dates.",
      role: "Explorer",
      leader: false,
      photoUrl: "/plan/avatars/adina.jpg",
      profileKey: "Adina",
    },
    {
      name: "Eitan & Gabi",
      lore: "Couple · two seats, one ballot.",
      role: "Couple",
      leader: false,
      photoUrl: "/plan/avatars/eitan-gabi.jpg",
      profileKey: "Eitan & Gabi",
      joined: true,
    },
    {
      name: "Noy & Sebas",
      lore: "Couple · two seats, one ballot.",
      role: "Couple",
      leader: false,
      photoUrl: "/plan/avatars/noy-sebas.jpg",
      profileKey: "Noy & Sebas",
      joined: true,
    },
  ];

  const members: TripMember[] = names.map((n, i) => ({
    id: `mem_${tripId}_${i + 1}`,
    tripId,
    userId: i === 0 ? owner.id : null,
    slotLabel: `P${i + 1}`,
    displayName: n.name,
    loreDescription: n.lore,
    role: n.role,
    photoUrl: n.photoUrl,
    isLeader: n.leader,
    joinedAt: i === 0 || n.joined ? now : null,
    color: COLORS[i % COLORS.length],
  }));

  const byKey: Record<string, TripMember> = {};
  names.forEach((n, i) => {
    byKey[n.profileKey] = members[i];
  });
  // Owner display name may differ from Arik — still map seed votes to seat 0 as Arik.
  byKey.Arik = members[0];

  const invite: Invite = {
    id: "inv_demo_madrid",
    tripId,
    token: inviteToken,
    createdBy: owner.id,
    uses: 0,
    active: true,
  };

  const options: TripOption[] = [
    {
      id: "flt-ux-25-1-0115",
      tripId,
      type: "flight",
      provider: "demo",
      title: "TLV → MAD · Air Europa",
      subtitle: "Tue 25 May – Tue 1 Jun · Nonstop · overnight return 01:15",
      priceAmount: 279,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "Air Europa", depart: "08:05", arrive: "12:30", retDep: "01:15", retArr: "07:05" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "flt-ux-26-2-0115",
      tripId,
      type: "flight",
      provider: "demo",
      title: "TLV → MAD · Air Europa",
      subtitle: "Wed 26 May – Wed 2 Jun · Nonstop · 2 full days after wedding",
      priceAmount: 279,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "Air Europa", depart: "08:05", arrive: "12:30", retDep: "01:15", retArr: "07:05" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "flt-ux-8d",
      tripId,
      type: "flight",
      provider: "demo",
      title: "TLV → MAD · Air Europa · 8 days",
      subtitle: "Mon 24 May – Tue 1 Jun · Nonstop",
      priceAmount: 338,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "Air Europa" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "flt-api-air-europa-0525-0602-0805-0115",
      tripId,
      type: "flight",
      provider: "demo",
      title: "TLV → MAD · Air Europa (API fare)",
      subtitle: "Tue 25 May – Wed 2 Jun · Nonstop",
      priceAmount: 279,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "Air Europa", depart: "08:05", retDep: "01:15" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "flt-ib-26-2",
      tripId,
      type: "flight",
      provider: "demo",
      title: "TLV → MAD · Iberia",
      subtitle: "Wed 26 May – Wed 2 Jun · Nonstop · afternoon return",
      priceAmount: 302,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "Iberia", depart: "18:35", arrive: "23:00", retDep: "17:30", retArr: "23:20" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "flt-ly-25-1",
      tripId,
      type: "flight",
      provider: "demo",
      title: "TLV → MAD · EL AL",
      subtitle: "Tue 25 May – Tue 1 Jun · Nonstop",
      priceAmount: 326,
      priceCurrency: "USD",
      pricePerPerson: true,
      dataJson: { airline: "EL AL", depart: "17:15", arrive: "21:30", retDep: "10:35", retArr: "16:20" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-nh-abascal",
      tripId,
      type: "stay",
      provider: "demo",
      title: "NH Collection Madrid Abascal",
      subtitle: "4★ Hotel · Chamberí · wedding hotel · group rate",
      priceCurrency: "USD",
      pricePerPerson: false,
      imageUrl:
        "https://imgcy.trivago.com/c_fill,d_dummy.jpeg,e_sharpen:60,f_auto,h_267,q_40,w_400/partner-images/f9/1c/0583d975ab06d3850118bff4b0135434fa8481dda7a81ecbb718adc36eba",
      dataJson: { nights: 7, area: "Chamberí", weddingHotel: true },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-libere-malasana",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Líbere Madrid Malasaña",
      subtitle: "Aparthotel · Malasaña",
      priceAmount: 687,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 7, area: "Malasaña" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-libere-chamberi",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Líbere Madrid Chamberí",
      subtitle: "Aparthotel · Chamberí",
      priceAmount: 719,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 7, area: "Chamberí" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-api-beautiful-apartment-in-quevedo-downtown-",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Beautiful apartment in Quevedo (Downtown Madrid)",
      subtitle: "Apartment · Chamberí · Quevedo",
      priceAmount: 568,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 7, area: "Chamberí" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-api-gran-via-by-skykey",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Gran Via By Skykey",
      subtitle: "Apartment · Malasaña · Gran Vía",
      priceAmount: 487,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 7, area: "Gran Vía" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-api-penthouse-with-terraces-on-gran-via-cent",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Penthouse with terraces on Gran Vía, center",
      subtitle: "Apartment · Central Madrid · terraces",
      priceAmount: 499,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 7, area: "Gran Vía" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-boho-chueca",
      tripId,
      type: "stay",
      provider: "demo",
      title: "Modern Boho Chic Haven · Chueca",
      subtitle: "Apartment · Chueca",
      priceAmount: 570,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 7, area: "Chueca" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "stay-nh-chamberi",
      tripId,
      type: "stay",
      provider: "demo",
      title: "NH Madrid Chamberí",
      subtitle: "3★ Hotel · Chamberí",
      priceAmount: 831,
      priceCurrency: "USD",
      pricePerPerson: false,
      dataJson: { nights: 7, area: "Chamberí" },
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "rec-mr-sala-de-despiece",
      tripId,
      type: "restaurant",
      provider: "demo",
      title: "Sala de Despiece",
      subtitle: "Chamberí · Creative Spanish",
      priceAmount: 55,
      priceCurrency: "EUR",
      pricePerPerson: true,
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "rec-salmon-guru",
      tripId,
      type: "restaurant",
      provider: "demo",
      title: "Salmon Guru",
      subtitle: "Las Letras · Cocktails",
      priceAmount: 18,
      priceCurrency: "EUR",
      pricePerPerson: true,
      fetchedAt: now,
      addedBy: members[1].id,
    },
    {
      id: "rec-hermanos-vinagre",
      tripId,
      type: "restaurant",
      provider: "demo",
      title: "Hermanos Vinagre",
      subtitle: "Chamberí · Trafalgar · Vermouth",
      priceAmount: 25,
      priceCurrency: "EUR",
      pricePerPerson: true,
      fetchedAt: now,
      addedBy: members[0].id,
    },
    {
      id: "rec-mr-toma-cafe",
      tripId,
      type: "activity",
      provider: "demo",
      title: "Toma Café",
      subtitle: "Chamberí · Specialty coffee",
      priceAmount: 0,
      priceCurrency: "EUR",
      fetchedAt: now,
      addedBy: members[2].id,
    },
  ];

  const optionIds = new Set(options.map((o) => o.id));

  /** Snapshot votes from Oktoberhouse demo ballot (only for seeded options). */
  const rawVotes: Array<{ voter: string; targetId: string; value: Vote["value"]; at: string; comment?: string }> = [
    { voter: "Arik", targetId: "flt-ux-8d", value: "yes", at: "2026-12-23T23:53:58.413Z" },
    { voter: "Arik", targetId: "flt-ux-25-1-0115", value: "yes", at: "2026-12-23T23:54:33.801Z" },
    { voter: "Arik", targetId: "stay-libere-malasana", value: "yes", at: "2026-12-24T00:12:33.253Z" },
    { voter: "Arik", targetId: "stay-libere-chamberi", value: "yes", at: "2026-12-24T00:13:09.431Z" },
    { voter: "Arik", targetId: "stay-api-beautiful-apartment-in-quevedo-downtown-", value: "yes", at: "2026-12-24T04:05:50.823Z" },
    { voter: "Arik", targetId: "stay-boho-chueca", value: "maybe", at: "2026-12-24T04:06:35.500Z" },
    { voter: "Arik", targetId: "stay-api-penthouse-with-terraces-on-gran-via-cent", value: "yes", at: "2026-12-24T16:21:46.193Z" },
    { voter: "Arik", targetId: "flt-ux-26-2-0115", value: "yes", at: "2026-12-24T05:37:00.518Z" },
    { voter: "Arik", targetId: "flt-api-air-europa-0525-0602-0805-0115", value: "yes", at: "2026-12-24T04:28:38.993Z" },
    { voter: "Arik", targetId: "stay-api-gran-via-by-skykey", value: "maybe", at: "2026-12-24T16:38:34.373Z" },
    { voter: "Batya", targetId: "flt-ux-25-1-0115", value: "yes", at: "2026-12-24T07:31:39.845Z" },
    { voter: "Batya", targetId: "flt-ux-26-2-0115", value: "yes", at: "2026-12-24T07:31:52.759Z" },
    { voter: "Batya", targetId: "stay-nh-abascal", value: "maybe", at: "2026-12-24T07:32:15.248Z" },
    { voter: "Batya", targetId: "stay-api-beautiful-apartment-in-quevedo-downtown-", value: "yes", at: "2026-12-24T07:32:20.858Z" },
    { voter: "Batya", targetId: "stay-nh-chamberi", value: "no", at: "2026-12-24T07:32:38.784Z" },
    { voter: "Batya", targetId: "stay-api-gran-via-by-skykey", value: "yes", at: "2026-12-24T07:32:50.496Z" },
  ];

  const votes: Vote[] = rawVotes
    .filter((v) => optionIds.has(v.targetId) && byKey[v.voter])
    .map((v) => ({
      id: `vote_${byKey[v.voter].id}_${v.targetId}`,
      tripId,
      targetType: "option" as const,
      targetId: v.targetId,
      memberId: byKey[v.voter].id,
      value: v.value,
      comment: v.comment,
      updatedAt: v.at,
    }));

  const notes: Note[] = [
    {
      id: "note-verify-chunk1",
      tripId,
      targetType: "option",
      targetId: "flt-ux-26-2-0115",
      memberId: byKey.Arik.id,
      body: "best dates imo @Batya @Adina @Noy & Sebas @Eitan & Gabi",
      createdAt: "2026-12-24T05:40:39.973Z",
    },
  ];

  const expenses: Expense[] = [
    {
      id: "exp_madrid_1",
      tripId,
      description: "Stay deposit · Chamberí apartment",
      category: "stay",
      amountMinor: 42000,
      currency: "EUR",
      fxRateToTripCurrency: 1,
      tripAmountMinor: 42000,
      expenseDate: "2026-12-20",
      splitMethod: "equal",
      payers: [{ memberId: members[0].id, paidMinor: 42000 }],
      splits: members.map((m) => ({
        memberId: m.id,
        owedMinor: Math.round(42000 / members.length),
      })),
      createdBy: members[0].id,
      createdAt: now,
    },
    {
      id: "exp_madrid_2",
      tripId,
      description: "Welcome dinner · Malasaña",
      category: "food",
      amountMinor: 21000,
      currency: "EUR",
      fxRateToTripCurrency: 1,
      tripAmountMinor: 21000,
      expenseDate: "2026-12-22",
      splitMethod: "equal",
      payers: [{ memberId: members[1].id, paidMinor: 21000 }],
      splits: members.map((m) => ({
        memberId: m.id,
        owedMinor: Math.round(21000 / members.length),
      })),
      createdBy: members[1].id,
      createdAt: now,
    },
    {
      id: "exp_madrid_3",
      tripId,
      description: "Toledo day-trip tickets",
      category: "activity",
      amountMinor: 9800,
      currency: "EUR",
      fxRateToTripCurrency: 1,
      tripAmountMinor: 9800,
      expenseDate: "2026-12-23",
      splitMethod: "equal",
      payers: [{ memberId: members[0].id, paidMinor: 9800 }],
      splits: members.slice(0, 4).map((m) => ({
        memberId: m.id,
        owedMinor: 2450,
      })),
      createdBy: members[0].id,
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
      status: votes.some((v) => v.memberId === m.id && v.targetId.startsWith("stay-")) ? "done" : "open",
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
      id: "am_madrid_1",
      tripId,
      memberId: members[0].id,
      role: "assistant",
      content:
        "Hey — I'm Travis. This demo is Rafa & Maia's Madrid wedding trip: flights TLV↔MAD, Chamberí stays, Toledo, and the wedding at Castillo de Viñuelas. Vote, leave notes, and try the Tab — nothing here hits a production vote store.",
      createdAt: now,
    },
  ];

  return {
    trips: [trip],
    members,
    invites: [invite],
    options,
    votes,
    notes,
    expenses,
    missions,
    assistantMessages,
    activity: [
      {
        id: "act_madrid_1",
        tripId,
        actorMemberId: members[0].id,
        type: "trip_created",
        payload: { name: trip.name },
        source: "system",
        createdAt: now,
      },
      {
        id: "act_madrid_2",
        tripId,
        actorMemberId: members[0].id,
        type: "vote_cast",
        payload: { targetId: "flt-ux-26-2-0115", value: "yes" },
        source: "user",
        createdAt: "2026-12-24T05:37:00.518Z",
      },
      {
        id: "act_madrid_3",
        tripId,
        actorMemberId: members[1].id,
        type: "vote_cast",
        payload: { targetId: "stay-api-gran-via-by-skykey", value: "yes" },
        source: "user",
        createdAt: "2026-12-24T07:32:50.496Z",
      },
    ],
  };
}

export { COLORS };
