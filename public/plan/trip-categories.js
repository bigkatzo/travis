/** Live-trip labels, interest filtering and categories. The Madrid demo keeps its own catalog. */
const words = (s) =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);

const GENERIC = new Set(words(
  "a an and or the of in on at to for with some more lots lot good best great nice cool fun local locals all any " +
  "ski skiing snowboard snowboarding snow powder slopes apres resort resorts lesson lessons" + " " +
  "onsen onsens spa spas sauna hotsprings hot springs thermal baths wellness massage massages yoga relaxing relax relaxation chill chilling " +
  "food foods foodie foodies eating eat dining dinner dinners lunch breakfast brunch ramen sushi tacos tapas pizza pasta seafood street " +
  "restaurant restaurants cafe cafes coffee coffees bar bars pub pubs drink drinks drinking cocktails wine wines beer beers nightlife night nights " +
  "party parties partying club clubs clubbing dancing dance music live jazz concerts concert " +
  "tourist tourists tourism sightseeing sight seeing attractions attraction things thing stuff activity activities places place to do doing visit visiting " +
  "tour tours touring walking walk walks hiking hike hikes nature outdoor outdoors beach beaches sea ocean surfing surf swimming swim snorkeling snorkelling diving " +
  "parks park mountains mountain views viewpoints sunset sunsets scenery adventure adventures cycling biking bike bikes running " +
  "art arts museum museums gallery galleries culture cultural history historical historic historic architecture temples temple shrines shrine churches landmarks " +
  "shopping shops shop markets market souvenirs entertainment shows show theater theatre film films movies casino gaming games " +
  "family kids children friendly romantic romance honeymoon couples friends group trip trips vacation holiday holidays getaway weekend day days " +
  "explore exploration exploring discovery experience experiences balanced much we want wanna wanna like likes enjoy some time hang hanging out " +
  "work working remote coworking business conference conferences meetup meetups wedding celebration event events festival festivals " +
  "vegan vegetarian cheap affordable luxury expensive fine traditional authentic regional cuisine cuisines dessert desserts sweets ice cream " +
  "reading photography photos photo boat boats boat rides ride cruise sailing kayaking fishing golf tennis gym fitness sports " +
  "animals wildlife zoo aquarium waterfalls lakes lake islands island city cities town towns countryside neighborhood neighborhoods " +
  "no yes lots very really just also maybe maybe enjoy enjoy fun new new celebrations carnival"
));

export function isGenericInterest(title, context = {}) {
  const t = words(title);
  if (!t.length) return true;
  const dest = new Set(words(context.destination || ""));
  const meaningful = t.filter(w => !dest.has(w));
  if (!meaningful.length) return true;
  if (meaningful.every(w => GENERIC.has(w) || (w.endsWith("s") && GENERIC.has(w.slice(0, -1))))) return true;
  const normalized = t.join(" ");
  const known = (context.interests || []).some(i => words(i).join(" ") === normalized);
  // An interest copied verbatim into recommendations is still an interest unless it looks like a proper name.
  if (known && !/(^|\s)\p{Lu}/u.test(String(title || "").trim())) return true;
  return false;
}


export const LIVE_ACTIVITY_SECTIONS = {
  slopes: "Slopes",
  apres: "Après",
  onsen: "Onsen",
  beaches: "Beaches",
  water: "Water activities",
  food: "Food",
  nightlife: "Nightlife",
  culture: "Culture",
  outdoors: "Outdoors",
  wellness: "Wellness",
  shopping: "Shopping",
  entertainment: "Entertainment",
  sightseeing: "Sightseeing",
  family: "Family",
  business: "Business",
};

const SOURCES = {
  friend_pick: "Friend pick", friend_rec: "Friend pick", friend_recommendation: "Friend pick",
  google_places: "Google Places", google: "Google Places", places: "Places",
  mapbox: "Mapbox", openstreetmap: "OpenStreetMap", osm: "OpenStreetMap", geocode: "Places",
  engine: "Travis pick", curated: "Travis pick", travis: "Travis pick", ai: "Travis pick",
  editorial: "From guide", guide: "From guide", guide_import: "From guide", imported: "From guide",
  social_tastemaker: "Social pick", instagram: "Instagram", tiktok: "TikTok",
  wish_list: "Wish list", wish: "Wish list", agenda: "Wish list",
  user: "Your pick", custom: "Your pick", manual: "Your pick", member: "Trip member",
  iconic: "Iconic", insider: "Insider", local: "Local pick",
  duffel: "Duffel", nuitee: "Nuitee", nuitee_experiences: "Experiences",
  viator: "Viator", getyourguide: "GetYourGuide",
  locked: "Scheduled", anchor: "Scheduled", itinerary: "Itinerary", web: "Web",
};

export function cleanTripLabel(value) {
  const s = String(value || "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function tripSourceLabel(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const key = raw.toLowerCase().replace(/[\s-]+/g, "_");
  return SOURCES[key] || cleanTripLabel(raw);
}

export function tripTheme(trip) {
  const meta = trip?.metadata || {};
  const plan = meta.plan || {};
  const profile = meta.tripBrief?.profile || meta.intakeProfile || {};
  const text = [
    trip?.title, profile.occasion, plan.occasion, meta.occasion,
    ...(plan.activities?.interests || []), ...(plan.vibe || []),
    ...(plan.activities?.wishList || []).filter(w => w.status !== "dropped").map(w => w.title),
  ].filter(v => typeof v === "string").join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(ski|skiing|snowboard\w*|winter sports|snow trip)\b/.test(text) || /skiing trip/.test(text)) return "ski";
  if (/\b(beach\w*|surf\w*|diving|snorkel\w*|island)\b/.test(text)) return "beach";
  if (/\b(conference|business|work trip|coworking)\b/.test(text)) return "business";
  if (/\b(wedding|boda)\b/.test(text)) return "wedding";
  if (/\b(foodie|food trip|culinary)\b/.test(text)) return "food";
  return "general";
}

const RULES = [
  ["onsen", /\b(onsen\w*|hot springs?|public bath|thermal baths?|sento)\b/],
  ["wellness", /\b(spa|wellness|sauna|massage|yoga|hammam)\b/],
  ["slopes", /\b(ski\w*|snowboard\w*|winter sports|gondola|cable car|aerialway|chairlift)\b/],
  ["water", /\b(surf\w*|diving|dive|snorkel\w*|kayak\w*|boat\w*|marina|sailing|water sports|swimming pool)\b/],
  ["beaches", /\b(beach\w*)\b/],
  ["nightlife", /\b(night ?club|nightlife|bars?|pub|izakaya|wine bar|cocktail|brewer\w*|biergarten|casino|live music)\b/],
  ["food", /\b(restaurant\w*|food\w*|cafe|coffee|bakery|ramen|sushi|tea|ice cream|dining|fast food|bistro|pizz\w*|tapas|market\w*|food court)\b/],
  ["culture", /\b(museum\w*|gallery|galleries|art\w*|historic\w*|history|monument|place of worship|temple\w*|shrine\w*|church|cathedral|palace|castle|archaeolog\w*|heritage|memorial|landmark|culture\w*)\b/],
  ["shopping", /\b(shop\w*|mall|store|boutique|department store)\b/],
  ["family", /\b(zoo|aquarium|theme park|amusement park|playground|water park|kids)\b/],
  ["outdoors", /\b(park\w*|nature\w*|hik\w*|trail\w*|garden\w*|peak|mountain\w*|waterfall\w*|lake\w*|forest|national park|natural\w*|camp\w*|outdoor\w*|reserve|cycling|adventure)\b/],
  ["business", /\b(coworking|conference\w*|convention|business|meeting|exhibition center)\b/],
  ["entertainment", /\b(entertainment|theat\w*|cinema|movie\w*|concert\w*|stadium|arena|sports|bowling|arcade|festival\w*|karaoke|show|golf|dance)\b/],
  ["sightseeing", /\b(attraction\w*|viewpoint\w*|sightseeing|tourist\w*|tour\w*|observation\w*|landmark)\b/],
];

function matchRules(text) {
  const t = String(text || "").replace(/[_:/]+/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  for (const [key, re] of RULES) if (re.test(t)) return key;
  return "";
}

export function liveActivityCategory(item, theme = "general") {
  if (!item) return "sightseeing";
  const types = Array.isArray(item.types) ? item.types.filter(t => !["point_of_interest", "establishment", "friend_recommendation", "geocode"].includes(t)) : [];
  // Prefer provider place types; names and tags are only a fallback for user-added items.
  let key = "";
  for (const t of types) {
    key = matchRules(t);
    if (key) break;
  }
  if (!key) {
    const food = ["eat", "drink", "coffee", "bar", "food"].includes(item.kind);
    key = matchRules([item.tag && !/^(activity|food|friend pick|wish list|guide pick)$/i.test(item.tag) ? item.tag : "", item.name].join(" "));
    if (food && !["nightlife", "onsen"].includes(key)) key = "food";
  }
  if (!key) key = item.kind === "eat" ? "food" : "sightseeing";
  if (theme === "ski") {
    if (key === "nightlife") return "apres";
    if (key === "wellness") return "onsen";
  }
  if (theme !== "ski" && key === "slopes") return "outdoors";
  if (theme !== "beach" && key === "beaches") return theme === "ski" ? "outdoors" : "beaches";
  return key;
}

export function themeCategoryOrder(theme) {
  const preferred = {
    ski: ["slopes", "apres", "onsen", "food"],
    beach: ["beaches", "water", "food", "nightlife"],
    business: ["business", "food"],
    food: ["food", "shopping"],
    wedding: ["nightlife", "food", "culture"],
  }[theme] || [];
  return [...new Set([...preferred, ...Object.keys(LIVE_ACTIVITY_SECTIONS)])];
}

export const STAY_TYPE_LABELS = {
  hotel: "Hotel", apartment: "Apartment", hostel: "Hostel", budget: "Budget",
  aparthotel: "Aparthotel", midrange: "3★–4★", villa: "Villa", resort: "Resort",
  ryokan: "Ryokan", chalet: "Chalet", house: "House", guesthouse: "Guesthouse",
  homestay: "Homestay", cabin: "Cabin", other: "Other stays",
};

