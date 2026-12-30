"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Travis } from "@/components/travis/Travis";
import {
  TravisChatBubble,
  TravisChatThread,
  type TravisChatThreadMessage,
} from "@/components/travis-chat";
import { AreaGuideCard } from "@/components/create-trip/AreaGuideCard";
import { TripBriefApprovalCard } from "@/components/create-trip/TripBriefApprovalCard";
import type { AreaGuideWithPhotos } from "@/lib/ai/area-guide";
import { createEmptyTripProfile, type TripBrief } from "@/lib/ai/trip-profile";

type Beat =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; guide?: boolean }
  | { kind: "card" }
  | { kind: "building" }
  | { kind: "done" };

/** Scripted, deterministic walkthrough. No LLM, provider, or trip-creation calls. */
const SCRIPT: Array<Beat & { wait: number }> = [
  { kind: "user", text: "Madrid with 6 friends for a wedding, late May 2027", wait: 700 },
  { kind: "assistant", text: "A wedding weekend in Madrid sounds great. Who is coming, and are you flying in from the same city?", wait: 1900 },
  { kind: "user", text: "7 of us flying from Tel Aviv, couples and shared rooms", wait: 1800 },
  { kind: "assistant", text: "Nice mix. Here are a few Madrid bases that keep everyone close to the action.", guide: true, wait: 2000 },
  { kind: "user", text: "Base us in Chamberí", wait: 2600 },
  { kind: "assistant", text: "Chamberí it is. I'd pair walkable stays there with a Toledo day trip and long group dinners, then fly TLV to MAD around May 26. Want me to build it?", wait: 1900 },
  { kind: "user", text: "Yes, build it", wait: 1800 },
  { kind: "assistant", text: "Here's your Madrid trip.", wait: 1600 },
  { kind: "card", wait: 900 },
  { kind: "building", wait: 2200 },
  { kind: "done", wait: 1400 },
];

const GUIDE: AreaGuideWithPhotos = {
  city: "Madrid",
  overview: "Three walkable bases, each with a different pace.",
  mapImageUrl: null,
  whatsappPollOptions: ["Chamberí", "Malasaña", "Salamanca"],
  areas: [
    { name: "Chamberí", lat: 40.434, lng: -3.7038, vibe: "Elegant, local, and calm at night", bestFor: "Groups who want great food nearby", photoUrl: "/plan/activities/Calle_de_Alcal_Madrid_02.jpg", photoQuery: "Madrid", photoSource: "gradient" },
    { name: "Malasaña", lat: 40.4265, lng: -3.7038, vibe: "Creative streets, bars, and late nights", bestFor: "Friends who want nightlife on foot", photoUrl: "/plan/activities/Madrid_Plaza_Mayor_48733706273.jpg", photoQuery: "Madrid", photoSource: "gradient" },
    { name: "Salamanca", lat: 40.43, lng: -3.684, vibe: "Upscale, leafy, and relaxed", bestFor: "A quieter, polished base", photoUrl: "/plan/splash/madrid-group.jpg", photoQuery: "Madrid", photoSource: "gradient" },
  ],
};

const BRIEF: TripBrief = {
  title: "Madrid wedding weekend",
  route: "Tel Aviv to Madrid",
  datesLabel: "May 26 to May 31, 2027",
  flexibilityLabel: "",
  travelersLabel: "7 friends",
  roomsLabel: "Couples and shared rooms",
  vibePurpose: "Wedding weekend",
  stayStyle: "Chamberí",
  preferredArea: "Chamberí",
  budgetCurrency: "EUR",
  activities: ["Toledo day trip", "Group dinners"],
  origin: "Tel Aviv",
  destination: "Madrid",
  startDate: "2027-05-26",
  endDate: "2027-05-31",
  travelerCount: 7,
  couples: 2,
  solos: 3,
  flexibilityDays: 0,
  currency: "EUR",
  summary: "Madrid wedding weekend for 7 friends.",
  profile: createEmptyTripProfile(),
};

export function MadridDemoChat() {
  const router = useRouter();
  const [messages, setMessages] = useState<TravisChatThreadMessage[]>([]);
  const [typing, setTyping] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [showCard, setShowCard] = useState(false);
  const [building, setBuilding] = useState(false);
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    let timer = 0;
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, ms);
      });

    async function run() {
      for (const beat of SCRIPT) {
        await sleep(beat.wait);
        if (cancelled.current) return;
        if (beat.kind === "user") {
          for (let i = 1; i <= beat.text.length; i += 2) {
            if (cancelled.current) return;
            setTyping(beat.text.slice(0, i));
            await sleep(28);
          }
          await sleep(250);
          if (cancelled.current) return;
          setTyping("");
          setMessages((m) => [...m, { id: "u" + m.length, role: "user", content: beat.text }]);
          setDrafting(true);
        } else if (beat.kind === "assistant") {
          setDrafting(false);
          setMessages((m) => [
            ...m,
            {
              id: "a" + m.length,
              role: "assistant",
              content: beat.text,
              inlineCard: beat.guide ? (
                <AreaGuideCard guide={GUIDE} onSelectArea={() => undefined} onTakeTheLead={() => undefined} disabled />
              ) : undefined,
            },
          ]);
        } else if (beat.kind === "card") {
          setDrafting(false);
          setShowCard(true);
        } else if (beat.kind === "building") {
          setBuilding(true);
        } else if (beat.kind === "done") {
          window.location.replace("/demo/madrid");
        }
      }
    }
    void run();
    return () => {
      cancelled.current = true;
      window.clearTimeout(timer);
    };
  }, [router]);

  function exit() {
    cancelled.current = true;
    window.location.assign(`/app/create?new=${Date.now().toString(36)}`);
  }

  return (
    <div className="app-signin-shell flex h-[100dvh] min-h-[100dvh] flex-col overflow-hidden px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5 sm:px-6">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-[440px] flex-1 flex-col lg:max-w-[480px] lg:pt-8">
        <div className="mb-4 flex items-center justify-between">
          <span className="rounded-full bg-[#FFDA55] px-2.5 py-1 text-[12px] font-bold text-[#171921]">Demo</span>
          <div className="flex items-center gap-3 text-[14px] font-semibold text-[var(--muted-foreground)]">
            {!building ? (
              <button type="button" onClick={() => window.location.replace("/demo/madrid")} className="transition hover:text-[var(--foreground)]">
                Skip
              </button>
            ) : null}
            <button type="button" onClick={exit} className="transition hover:text-[var(--foreground)]">
              Exit
            </button>
          </div>
        </div>

        {building ? (
          <div className="flex min-h-[50vh] flex-1 flex-col items-center justify-center text-center">
            <Travis size={96} expression="thinking" pose="cruise" />
            <p className="mt-5 font-display text-xl font-bold tracking-tight">Building your Madrid trip</p>
          </div>
        ) : showCard ? (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pb-4">
            <TravisChatBubble role="assistant" content="Here's your Madrid trip." expression="celebrating" />
            <TripBriefApprovalCard brief={BRIEF} onApprove={() => window.location.replace("/demo/madrid")} onKeepTweaking={() => undefined} hideActions />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <TravisChatThread
              messages={messages}
              drafting={drafting}
              composerValue={typing}
              onComposerChange={() => undefined}
              onSendMessage={() => undefined}
              onWidgetSubmit={() => undefined}
              composerPlaceholder="Demo playing"
            />
          </div>
        )}
      </div>
    </div>
  );
}
