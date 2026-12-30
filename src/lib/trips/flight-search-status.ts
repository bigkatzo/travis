export const SAME_AIRPORT_ERROR = "Departure and arrival use the same airport";
export const MISSING_DEPARTURE_MESSAGE = "Choose a departure city to see flights.";

export type FlightSearchStatus = {
  status: "ok" | "empty" | "error" | "skipped";
  message: string | null;
  hiddenTestInventory?: number;
};

type Unit = { provider: string; status: string; error?: string };

/** User-facing summary of a flight search. Never report a provider failure as no flights. */
export function summarizeFlightSearch(
  units: Unit[],
  flightCount: number,
  options: { skipped?: boolean; hiddenTestInventory?: number } = {},
): FlightSearchStatus {
  const flights = units.filter((u) => u.provider === "duffel");
  const failed = flights.filter((u) => !["ok", "empty", "skipped"].includes(u.status));
  if (flightCount > 0) {
    const partial = failed.length > 0;
    return {
      status: "ok",
      message: partial ? "Some flight searches failed, so this list may be incomplete." : null,
    };
  }
  if (options.skipped) {
    return { status: "skipped", message: "Flight search was skipped for this trip. Ask Travis to search for flights if you want them." };
  }
  if (failed.length) {
    const first = failed[0]!;
    const error = first.error || "";
    if (failed.every((u) => u.error === SAME_AIRPORT_ERROR)) {
      return { status: "skipped", message: MISSING_DEPARTURE_MESSAGE };
    }
    let message: string;
    if (error.startsWith("Could not find an airport for ")) {
      message = error.replace(/[.]+$/, "") + ". Tell Travis which airport to use.";
    } else if (error === "Flight search is not configured") {
      message = "Flight search isn't set up right now.";
    } else if (first.status === "rate_limited") {
      message = "The flight provider is limiting requests right now. Ask Travis to try again in a minute.";
    } else if (first.status === "timeout") {
      message = "The flight provider took too long to respond. Ask Travis to search again.";
    } else if (first.status === "not_enabled") {
      message = "The flight provider refused the search. Access to flights may not be enabled.";
    } else {
      message = "The flight search failed because the flight provider returned an error. Ask Travis to search again.";
    }
    return { status: "error", message };
  }
  if (options.hiddenTestInventory) {
    return {
      status: "empty",
      message: "Only test flights were returned for this route, so no live fares are shown.",
      hiddenTestInventory: options.hiddenTestInventory,
    };
  }
  if (!flights.length) {
    return { status: "skipped", message: "Flights haven't been searched for this trip yet. Ask Travis to search for flights." };
  }
  return { status: "empty", message: "The flight provider returned no flights for this route and these dates." };
}

/** Persist only a bounded, known summary from a client or server snapshot. */
export function savedFlightSearchStatus(snapshot: { recommendations?: unknown }): FlightSearchStatus | null {
  const rec = snapshot.recommendations as { flightSearchStatus?: FlightSearchStatus } | null | undefined;
  const s = rec?.flightSearchStatus;
  if (!s || !["ok", "empty", "error", "skipped"].includes(s.status)) return null;
  return {
    status: s.status,
    message: typeof s.message === "string" ? s.message.slice(0, 300) : null,
  };
}
