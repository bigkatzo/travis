import { Suspense, type ReactNode } from "react";
import { parseTripContext } from "@/lib/trip-companion/trip-nav";
import { TripContextProvider } from "./TripSubpageNav";

export type TripSearchParams = Promise<Record<string, string | string[] | undefined>>;

async function WithTrip({
  searchParams,
  children,
}: {
  searchParams: TripSearchParams;
  children: ReactNode;
}) {
  const value = (await searchParams).trip;
  const trip = parseTripContext(Array.isArray(value) ? value[0] : value);
  return <TripContextProvider trip={trip}>{children}</TripContextProvider>;
}

export function TripContextGate(props: { searchParams: TripSearchParams; children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-dvh" />}>
      <WithTrip {...props} />
    </Suspense>
  );
}
