export type TripStarter = {
  label: string;
  prompt: string;
  type: string;
  /** Good travel months, 1 = January. Omitted for trips that work year-round. */
  months?: readonly number[];
};

export const TRIP_STARTERS: readonly TripStarter[] = [
  { label: "Bachelor in Tulum", type: "group", prompt: "A bachelor party in Tulum with my friends, with beach days and nights out", months: [1, 2, 3, 4, 11, 12] },
  { label: "Cabo bachelorette", type: "group", prompt: "A bachelorette weekend in Los Cabos with my friends", months: [1, 2, 3, 4, 5, 10, 11, 12] },
  { label: "Friends' birthday", type: "group", prompt: "My friends and I want to celebrate a birthday in Medellín" },
  { label: "Cartagena wedding", type: "group", prompt: "Attending a friend's wedding in Cartagena and staying a few days after" },
  { label: "Cancún spring break", type: "group", prompt: "Spring break in Cancún with a group of friends", months: [3, 4] },
  { label: "Bali honeymoon", type: "couples", prompt: "A romantic honeymoon in Bali, split between Ubud and the beach", months: [4, 5, 6, 7, 8, 9, 10] },
  { label: "Paris anniversary", type: "couples", prompt: "Celebrating our anniversary as a couple in Paris" },
  { label: "Santorini romance", type: "couples", prompt: "A relaxing couples trip to Santorini with sunset views", months: [5, 6, 9, 10] },
  { label: "Kyoto for two", type: "couples", prompt: "A couples trip to Kyoto with temples and quiet ryokans", months: [3, 4, 5, 10, 11] },
  { label: "Solo in Japan", type: "solo", prompt: "My first solo trip to Japan, exploring Tokyo and Osaka", months: [3, 4, 5, 10, 11] },
  { label: "Solo Peru trip", type: "solo", prompt: "Traveling solo through Peru to see Cusco and Machu Picchu", months: [5, 6, 7, 8, 9] },
  { label: "Solo in Seoul", type: "solo", prompt: "A solo trip to Seoul to meet people and explore the city" },
  { label: "Disney with kids", type: "family", prompt: "A family vacation with the kids to Disney World in Orlando" },
  { label: "Costa Rica family", type: "family", prompt: "A family trip to Costa Rica with kids, seeing wildlife and beaches", months: [1, 2, 3, 4, 12] },
  { label: "London with kids", type: "family", prompt: "A London family vacation with museums and activities for kids" },
  { label: "Work in Singapore", type: "business", prompt: "Working in Singapore for a few days and staying for the weekend" },
  { label: "Work in Dubai", type: "business", prompt: "A business trip to Dubai with extra days for sightseeing", months: [1, 2, 3, 4, 11, 12] },
  { label: "Work in NYC", type: "business", prompt: "Combining a business trip to New York with a few days off" },
  { label: "Ibiza parties", type: "nightlife", prompt: "A week of beach clubs and parties in Ibiza with friends", months: [6, 7, 8, 9] },
  { label: "Berlin nightlife", type: "nightlife", prompt: "A weekend in Berlin for clubs, electronic music and late nights" },
  { label: "Bangkok nights out", type: "nightlife", prompt: "A lively trip to Bangkok with rooftop bars and night markets", months: [1, 2, 11, 12] },
  { label: "Oaxaca food tour", type: "food", prompt: "A food tour in Oaxaca with markets, street food and cooking classes" },
  { label: "Vegan CDMX trip", type: "food", prompt: "A vegan food trip to Mexico City with plant-based restaurants and cafés" },
  { label: "Tokyo ramen", type: "food", prompt: "A Tokyo food trip focused on ramen, sushi and street food" },
  { label: "Tuscany wine trip", type: "food", prompt: "A weekend in Tuscany for wine tasting and Italian cooking", months: [4, 5, 6, 9, 10] },
  { label: "Hike Patagonia", type: "adventure", prompt: "Hiking through Patagonia in Torres del Paine", months: [1, 2, 3, 11, 12] },
  { label: "Kenya safari", type: "adventure", prompt: "A safari in Kenya to see wildlife in the Maasai Mara", months: [1, 2, 6, 7, 8, 9, 10] },
  { label: "Iceland auroras", type: "adventure", prompt: "Chasing the northern lights and visiting hot springs in Iceland", months: [1, 2, 3, 10, 11, 12] },
  { label: "Queenstown thrills", type: "adventure", prompt: "An action-packed adventure week in Queenstown with hiking and bungee jumping" },
  { label: "Ski in Chamonix", type: "ski", prompt: "A ski trip to Chamonix with my friends", months: [1, 2, 3, 12] },
  { label: "Chile ski week", type: "ski", prompt: "A week of skiing in Valle Nevado, Chile", months: [6, 7, 8, 9] },
  { label: "Ski in Japan", type: "ski", prompt: "A snowboarding and skiing trip to Niseko, Japan", months: [1, 2, 3] },
  { label: "Holbox beach", type: "beach", prompt: "Slow beach days on Isla Holbox with warm water and sunsets", months: [1, 2, 3, 4, 5, 6, 11, 12] },
  { label: "Thai island trip", type: "beach", prompt: "Island hopping between beaches in Phuket, Krabi and Koh Phi Phi", months: [1, 2, 3, 4, 11, 12] },
  { label: "Punta Cana beach", type: "beach", prompt: "An all-inclusive beach getaway in Punta Cana", months: [1, 2, 3, 4, 5, 11, 12] },
  { label: "Baja road trip", type: "road", prompt: "A road trip down Baja California from Tijuana to Los Cabos", months: [1, 2, 3, 4, 10, 11, 12] },
  { label: "Amalfi road trip", type: "road", prompt: "A scenic road trip along the Amalfi Coast", months: [4, 5, 6, 9, 10] },
  { label: "California road trip", type: "road", prompt: "Driving the Pacific Coast Highway from San Francisco to Los Angeles", months: [4, 5, 6, 9, 10] },
  { label: "Rio Carnival", type: "event", prompt: "Going to Rio de Janeiro for Carnival and the samba parades", months: [2] },
  { label: "Mexico City F1", type: "event", prompt: "Watching the Formula 1 Mexican Grand Prix in Mexico City", months: [10, 11] },
  { label: "Munich Oktoberfest", type: "event", prompt: "Going to Oktoberfest in Munich with friends", months: [9, 10] },
  { label: "Día de Muertos", type: "event", prompt: "Spending Día de Muertos in Oaxaca with altars, parades and local food", months: [10, 11] },
  { label: "CDMX live concert", type: "event", prompt: "A trip to Mexico City to catch a live concert and explore the city" },
  { label: "Coachella festival", type: "event", prompt: "Going to the Coachella music festival with friends", months: [4] },
  { label: "Tokyo sakura trip", type: "event", prompt: "Seeing the cherry blossoms in Tokyo and Kyoto", months: [3, 4] },
  { label: "Lisbon city break", type: "city", prompt: "A long weekend in Lisbon for sightseeing and good cafés" },
  { label: "Marrakech getaway", type: "city", prompt: "A few days in Marrakech exploring souks, riads and gardens", months: [3, 4, 5, 10, 11] },
  { label: "Europe by rail", type: "multi", prompt: "A two-week train trip through Amsterdam, Berlin and Prague with friends", months: [4, 5, 6, 7, 8, 9] },
  { label: "Colombia city tour", type: "multi", prompt: "A trip through Bogotá, Medellín and Cartagena", months: [1, 2, 3, 7, 8, 12] },
  { label: "Vietnam city tour", type: "multi", prompt: "Traveling from Hanoi to Ho Chi Minh City through Vietnam", months: [2, 3, 4, 10, 11] },
  { label: "Remote in Lisbon", type: "remote", prompt: "Spending a month working remotely from Lisbon with good Wi-Fi and coworking" },
  { label: "Work from Canggu", type: "remote", prompt: "A month of remote work in Canggu, Bali, with surfing after work", months: [4, 5, 6, 7, 8, 9, 10] },
  { label: "Budget Guatemala", type: "budget", prompt: "A budget trip to Guatemala, visiting Antigua and Lake Atitlán", months: [1, 2, 3, 4, 11, 12] },
  { label: "Budget Asia trip", type: "budget", prompt: "A cheap backpacking trip through Thailand, Laos and Cambodia", months: [1, 2, 11, 12] },
  { label: "Luxury Maldives", type: "luxury", prompt: "A luxury stay in an overwater villa in the Maldives", months: [1, 2, 3, 4, 11, 12] },
  { label: "Luxury Cape Town", type: "luxury", prompt: "A luxury trip to Cape Town with fine dining and private tours", months: [1, 2, 3, 11, 12] },
];

/** Prefer trips that fit the coming weeks and the next few months. */
export function starterWeight(chip: TripStarter, now: Date): number {
  if (!chip.months || chip.months.length === 0) return 3;
  const month = now.getMonth();
  const daysInMonth = new Date(now.getFullYear(), month + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate();
  // Late in the month, look mainly at the following months.
  const lookahead = [daysLeft >= 10 ? 1 : 0, 1, 1, 0.6];
  let best = 0;
  lookahead.forEach((weight, offset) => {
    const target = ((month + offset) % 12) + 1;
    if (chip.months!.includes(target)) best = Math.max(best, weight);
  });
  if (best === 0) return 0;
  // Give short seasonal windows, like festivals, a little extra priority.
  return best * (chip.months.length <= 3 ? 7 : 5);
}

export function pickTripStarters(
  count = 3,
  now = new Date(),
  pool: readonly TripStarter[] = TRIP_STARTERS,
  random: () => number = Math.random,
): TripStarter[] {
  const picked: TripStarter[] = [];
  let remaining = pool
    .map((chip) => ({ chip, weight: starterWeight(chip, now) }))
    .filter((entry) => entry.weight > 0);
  while (picked.length < count && remaining.length > 0) {
    const total = remaining.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = random() * total;
    let index = remaining.length - 1;
    for (let i = 0; i < remaining.length; i++) {
      roll -= remaining[i].weight;
      if (roll < 0) {
        index = i;
        break;
      }
    }
    const chosen = remaining[index].chip;
    picked.push(chosen);
    remaining = remaining.filter((entry) => entry.chip.type !== chosen.type);
  }
  return picked;
}
