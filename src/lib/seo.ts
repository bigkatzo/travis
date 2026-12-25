/** Shared SEO copy for travis.run. No em dashes. */

export const SITE_URL = "https://travis.run";

export const SITE_NAME = "Travis";

export const SITE_TITLE = "Travis | Group Travel Planner for Friends";

export const SITE_DESCRIPTION =
  "Plan trips with friends. Vote on flights and stays, build a shared itinerary, and split travel expenses. Travis is the AI travel agent for groups.";

export const SITE_TAGLINE = "Travel, made multiplayer.";

export const OG_ALT =
  "Travis. Travel, made multiplayer. Group trip planner for flights, stays, itineraries, and splitting expenses.";

export const OG_SUBLINE =
  "Group trip planner for flights, stays, itineraries, and splitting expenses.";

/** Active share card: light cream (`public/og-image.png`). Alternate flat green: `public/og-image-green.png`. */

export const SITE_KEYWORDS = [
  "group travel planner",
  "multiplayer travel app",
  "plan trips with friends",
  "vote on flights and stays",
  "shared itinerary",
  "split travel expenses",
  "AI travel agent for groups",
  "group trip planner",
  "Travis",
];

export const NOINDEX_ROBOTS = {
  index: false,
  follow: false,
  googleBot: {
    index: false,
    follow: false,
  },
} as const;
