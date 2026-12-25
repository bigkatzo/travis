import { Suspense } from "react";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import TripPage from "./trip-client";

function Fallback() {
  return <TravisBrandSplash className="min-h-dvh w-full" />;
}

export default function TripRoutePage() {
  return (
    <Suspense fallback={<Fallback />}>
      <TripPage />
    </Suspense>
  );
}
