import { Suspense } from "react";
import InviteJoinPage from "./invite-client";

function Fallback() {
  return (
    <div
      className="grid min-h-dvh place-items-center text-white"
      style={{ background: "linear-gradient(160deg, #073B30, #19C76B)" }}
    >
      <p className="font-display font-bold">Loading invite…</p>
    </div>
  );
}

export default function InviteRoutePage() {
  return (
    <Suspense fallback={<Fallback />}>
      <InviteJoinPage />
    </Suspense>
  );
}
