import { Suspense } from "react";
import TripPage from "./trip-client";

function Fallback() {
  return (
    <div className="grid min-h-dvh place-items-center text-[var(--deep-forest)]">
      <p className="font-display font-bold">Loading trip…</p>
    </div>
  );
}

export default function TripRoutePage() {
  return (
    <Suspense fallback={<Fallback />}>
      <TripPage />
    </Suspense>
  );
}
