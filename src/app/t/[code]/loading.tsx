import { TripLoadingSkeleton } from "@/components/app/TripLoadingSkeleton";
import { LoadingEscape } from "@/components/app/LoadingEscape";

export default function TripLoading() {
  return (
    <>
      <TripLoadingSkeleton />
      <LoadingEscape />
    </>
  );
}
