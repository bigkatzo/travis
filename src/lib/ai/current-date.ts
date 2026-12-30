import { DATE_PROPOSAL_RULES } from "@/lib/ai/date-proposal";
import { AsyncLocalStorage } from "node:async_hooks";

const timeZoneStore = new AsyncLocalStorage<string>();

export function withUserTimeZone<T>(timeZone: unknown, run: () => T): T {
  if (typeof timeZone === "string" && timeZone.length > 0 && timeZone.length < 64) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
      return timeZoneStore.run(timeZone, run);
    } catch {
      // Ignore an invalid client time zone.
    }
  }
  return run();
}

export function currentDate(): string {
  const timeZone = timeZoneStore.getStore() || "UTC";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return [part("year"), part("month"), part("day")].join("-");
}

export function withCurrentDate(system: string): string {
  return "Current date: " + currentDate() + " (" + (timeZoneStore.getStore() || "UTC") + "). "
    + "Use this date, not your training data, as today. For events and dates without a specified year, resolve the next upcoming occurrence on or after today, or an event currently ongoing. "
    + "Never propose a past year or past date. Ignore past occurrences in web results unless needed to identify the next one. " + DATE_PROPOSAL_RULES + "\n\n" + system;
}
