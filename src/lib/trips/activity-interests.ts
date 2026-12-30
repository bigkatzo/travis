/** Generic traveler interests become searches. Only named, real places become cards. */
const words = (s: string) =>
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

export function isGenericInterest(title: string, context: { destination?: string; interests?: string[] } = {}): boolean {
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

export type InterestSearch = { query: string; osmTerms: string; tags: string[]; category?: "food" | "activity" };

export function interestSearch(title: string, countryCode?: string | null): InterestSearch {
  const t = words(title).join(" ");
  if (/apres/.test(t)) return { query: "après-ski bars", osmTerms: "bar", tags: ["amenity:bar","amenity:pub","amenity:nightclub"], category: "activity" };
  if (/ski|snowboard|snow|powder|slopes/.test(t)) return { query: "ski resort", osmTerms: "ski", tags: ["landuse:winter_sports","leisure:resort","tourism:winter_sports","sport:skiing"], category: "activity" };
  if (/apres|apres ski/.test(t)) return { query: "après-ski bars", osmTerms: "bar", tags: ["amenity:bar","amenity:pub"], category: "activity" };
  if (/onsen|hot spring|thermal/.test(t)) return { query: "hot springs", osmTerms: "onsen", tags: ["amenity:public_bath","natural:hot_spring","leisure:spa"], category: "activity" };
  if (/ramen/.test(t)) return { query: "ramen restaurant", osmTerms: "ramen", tags: ["amenity:restaurant"], category: "food" };
  if (/sushi/.test(t)) return { query: "sushi restaurant", osmTerms: "sushi", tags: ["amenity:restaurant"], category: "food" };
  if (/party|parties|night|club|danc/.test(t)) return { query: "nightclub", osmTerms: "nightclub", tags: ["amenity:nightclub","amenity:bar","amenity:pub"], category: "activity" };
  if (/\b(bar|bars|pub|pubs|drink|drinks|cocktails|beer)\b/.test(t)) return { query: "bars and pubs", osmTerms: "pub", tags: ["amenity:bar","amenity:pub"], category: "food" };
  if (/wine/.test(t)) return { query: "wine bar", osmTerms: "wine", tags: ["amenity:bar","craft:winery"], category: "food" };
  if (/coffee|cafe/.test(t)) return { query: "cafe", osmTerms: "cafe", tags: ["amenity:cafe"], category: "food" };
  if (/food|restaurant|dining|eat|tapas|taco|pizza|seafood|vegan|vegetarian|dessert/.test(t)) {
    const special = /\b(tapas|tacos|pizza|seafood|vegan|vegetarian|dessert)\b/.exec(t)?.[1];
    return { query: special ? special + " restaurant" : "local restaurants", osmTerms: special || "restaurant", tags: ["amenity:restaurant","amenity:food_court","amenity:marketplace"], category: "food" };
  }
  if (/museum|art|gallery|galleries/.test(t)) return { query: "art museum", osmTerms: "museum", tags: ["tourism:museum","tourism:gallery"], category: "activity" };
  if (/temple|shrine|church|history|historical|culture|cultural/.test(t)) return { query: "historic and cultural sites", osmTerms: "temple", tags: ["amenity:place_of_worship","historic","tourism:museum"], category: "activity" };
  if (/beach|swimming|surf/.test(t)) return { query: /surf/.test(t) ? "surf spot" : "beach", osmTerms: "beach", tags: ["natural:beach","leisure:beach_resort"], category: "activity" };
  if (/hik|nature|park|outdoor|mountain|walk/.test(t)) return { query: "parks and hiking", osmTerms: "park", tags: ["leisure:park","leisure:nature_reserve","tourism:viewpoint","natural:peak"], category: "activity" };
  if (/spa|wellness|sauna|massage/.test(t)) return { query: "spa", osmTerms: "spa", tags: ["leisure:spa","leisure:sauna","amenity:public_bath"], category: "activity" };
  if (/shop|market/.test(t)) return { query: "markets and shopping", osmTerms: "market", tags: ["amenity:marketplace","shop:mall","shop:department_store"], category: "activity" };
  if (/tourist|sightsee|sight|attraction|explore|discovery|tour/.test(t)) return { query: "tourist attractions", osmTerms: "attraction", tags: ["tourism:attraction","tourism:viewpoint","tourism:museum","historic"], category: "activity" };
  if (/work|cowork/.test(t)) return { query: "coworking space", osmTerms: "coworking", tags: ["amenity:coworking_space","office:coworking"], category: "activity" };
  if (/relax|chill/.test(t) && countryCode === "JP") return { query: "onsen", osmTerms: "onsen", tags: ["amenity:public_bath","natural:hot_spring"], category: "activity" };
  return { query: String(title || "").trim(), osmTerms: String(title || "").trim(), tags: [], category: "activity" };
}

