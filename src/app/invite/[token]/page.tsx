import { Suspense } from "react";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import InviteJoinPage from "./invite-client";

function Fallback() {
  return <TravisBrandSplash className="min-h-dvh w-full" />;
}

export default function InviteRoutePage() {
  return (
    <Suspense fallback={<Fallback />}>
      <InviteJoinPage />
    </Suspense>
  );
}
