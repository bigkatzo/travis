"use client";

import { Suspense, useEffect, useId, useRef, useState } from "react";
import type { TripDateCard } from "@/lib/brain/dates";
import { useRouter, useSearchParams } from "next/navigation";
import {
  deleteChatDraft,
  loadChatDraft,
  markLoginHandoff,
  newChatDraftId,
  saveChatDraft,
  takeLoginHandoff,
} from "@/lib/create-trip/chat-drafts";
import { motion, useReducedMotion } from "framer-motion";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { Travis } from "@/components/travis/Travis";
import { CrewInviteStep } from "@/components/app/CrewInviteStep";
import {
  TravisChatBubble,
  TravisChatHero,
  TravisChatThread,
  type TravisChatThreadMessage,
} from "@/components/travis-chat";
import { AreaGuideCard } from "@/components/create-trip/AreaGuideCard";
import { AnonCreditGateCard } from "@/components/create-trip/AnonCreditGateCard";
import { CreateLoginGate } from "@/components/create-trip/CreateLoginGate";
import { TripBriefApprovalCard } from "@/components/create-trip/TripBriefApprovalCard";
import type { AreaGuideWithPhotos } from "@/lib/ai/area-guide";
import { useDemoStore } from "@/lib/demo-store";
import { itinerarySeedFromProfile } from "@/lib/ai/itinerary-anchors";
import {
  createEmptyTripProfile,
  tripBriefToSearchMessage,
  type TripBrief,
  type TripProfile,
} from "@/lib/ai/trip-profile";
import { useSession } from "@/lib/auth-client";
import { GUEST_CREATE_ENABLED } from "@/lib/create-trip/guest-create";
import {
  decideCreateGate,
  isUsableCaptainName,
  pickCaptainName,
  shouldAutoCreateAfterAuth,
} from "@/lib/create-trip/auto-create";
import {
  AnonCreditLimitError,
  callIntakeChat,
} from "@/lib/create-trip/intake-client";
import {
  buildPendingCreateDraft,
  clearPendingCreateDraft,
  consumePendingCreateDraft,
  savePendingCreateDraft,
} from "@/lib/create-trip/pending-draft";
import {
  ANON_CREDIT_LIMIT_CODE,
  ANON_CREDIT_LIMIT_MESSAGE,
} from "@/lib/security/anon-credits-shared";
import type { TripPlanSnapshot } from "@/lib/trips/explore-persist";
import { TRIP_STARTERS as STARTERS } from "@/lib/create-trip/starter-chips";

type Step =
  | "compose"
  | "chat"
  | "brief"
  | "searching"
  | "login_gate"
  | "error";

/** Client-only thinking copy while login is up (no provider fetches yet). */
const LOGIN_THINKING_BEATS = [
  "Travis is thinking…",
  "Shaping your trip card…",
  "Building your trip…",
] as const;

/** Real search beats only after auth, once plan-from-chat is in flight. */
const SEARCH_BEATS = [
  "Searching live flights, stays, and dates…",
  "Ranking flights",
  "Ranking stays",
  "Building your trip",
] as const;

function CreateTripRoute() {
  const params = useSearchParams();
  const fresh = params.get("new");
  const draftId = params.get("draft");
  const [visit, setVisit] = useState(0);
  const hidden = useRef(false);
  const hideTimer = useRef(0);
  // Next keeps visited pages alive; start over when this one is shown again.
  useEffect(() => {
    window.clearTimeout(hideTimer.current);
    if (hidden.current) {
      hidden.current = false;
      setVisit((v) => v + 1);
    }
    return () => {
      hideTimer.current = window.setTimeout(() => {
        hidden.current = true;
      }, 0);
    };
  }, []);
  return (
    <CreateTripPage
      key={`${fresh || ""}|${draftId || ""}|${visit}`}
      startFresh={fresh !== null}
      resumeDraftId={draftId}
    />
  );
}

export default function CreateTripPageSuspense() {
  return (
    <Suspense fallback={<TravisBrandSplash className="min-h-dvh w-full" />}>
      <CreateTripRoute />
    </Suspense>
  );
}

function CreateTripPage({
  startFresh,
  resumeDraftId,
}: {
  startFresh: boolean;
  resumeDraftId: string | null;
}) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { ready } = useDemoStore();
  const { data: session, isPending: sessionPending } = useSession();
  const isAuthenticated = Boolean(session?.user?.id);

  const reactId = useId().replace(/:/g, "");
  const [step, setStep] = useState<Step>("compose");
  const [raw, setRaw] = useState("");
  const [composer, setComposer] = useState("");
  const [messages, setMessages] = useState<TravisChatThreadMessage[]>([]);
  const [profile, setProfile] = useState<TripProfile>(createEmptyTripProfile);
  const [brief, setBrief] = useState<TripBrief | null>(null);
  /** Chat confirm already approved, so the gate shows the brief without Approve. */
  const [chatConfirmed, setChatConfirmed] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [beat, setBeat] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [chipSuggestions, setChipSuggestions] = useState<string[]>([]);
  const [areaGuide, setAreaGuide] = useState<AreaGuideWithPhotos | null>(null);
  // Multi-city: keep each city's area card on the message that introduced it.
  const [areaGuidesByMessage, setAreaGuidesByMessage] = useState<Record<string, AreaGuideWithPhotos>>({});
  const [intakeDateCards, setIntakeDateCards] = useState<Record<string, TripDateCard>>({});
  const [intakeDateView, setIntakeDateView] = useState<{ id: string; depart: string; return: string } | null>(null);
  const [areaGuideMessageId, setAreaGuideMessageId] = useState<string | null>(
    null,
  );
  const [creditGated, setCreditGated] = useState(false);
  const [turnError, setTurnError] = useState(false);
  const [captainName, setCaptainName] = useState("");
  const draftUiRestored = useRef(false);
  const chatDraftId = useRef<string>(resumeDraftId || "");
  const lastSnapshot = useRef<{ messages: TravisChatThreadMessage[]; profile: TripProfile } | null>(null);
  const userId = session?.user?.id || null;
  const authResumeHandled = useRef(false);
  /** In-place OTP: queue create so the auth effect starts it once session is true. */
  const createAfterAuthRef = useRef<{
    brief: TripBrief;
    name: string;
  } | null>(null);
  const createInFlight = useRef(false);
  const guestMode = useRef(false);
  const savedTripSlug = useRef<string | null>(null);
  const [crewSlug, setCrewSlug] = useState<string | null>(null);
  const [crewBuild, setCrewBuild] = useState<"building" | "ready" | "error">("building");
  const crewHold = useRef(false);
  const crewLeft = useRef(false);
  const turnInFlight = useRef(false);
  const failedTurn = useRef<{
    messages: TravisChatThreadMessage[];
    profile: TripProfile;
    forceApproval?: boolean;
  } | null>(null);

  /** Signed-in accounts without a name still go straight to building. */
  function accountName(): string {
    const named = pickCaptainName({ sessionName: session?.user?.name });
    if (named || !session?.user) return named;
    const local = String(session.user.email || "").split("@")[0]!.split(/[._+\-\d]/)[0] || "";
    const fromEmail = local ? local[0]!.toUpperCase() + local.slice(1) : "";
    return pickCaptainName({ sessionName: fromEmail }) || "Host";
  }

  function sessionNamePrefill(): string {
    return pickCaptainName({ sessionName: session?.user?.name });
  }

  /** Prefer captured name, then a real account name. */
  function resolveCaptainName(fallback?: string | null): string {
    return pickCaptainName({
      captainName: captainName || fallback,
      sessionName: accountName(),
    });
  }

  /**
   * After one approval (card or chat confirm): queue create_trip draft, then
   * create once authenticated. Name lives on the card / login gate.
   */
  function enterTripGate(
    activeBrief: TripBrief,
    nameOverride?: string,
    opts?: { chatConfirmed?: boolean },
  ) {
    setBrief(activeBrief);
    const decision = decideCreateGate({
      isAuthenticated,
      captainName: nameOverride || captainName,
      sessionName: accountName(),
    });

    if (decision.action === "need_name") {
      persistDraft("create_trip", {
        brief: activeBrief,
        reachedBrief: true,
      });
      // Chat confirm is the one approval. Signed out with no name: the login
      // gate asks for the Captain name, so no second approval on the card.
      if (opts?.chatConfirmed && !isAuthenticated) {
        authResumeHandled.current = false;
        setBeat(0);
        setStep("login_gate");
        return;
      }
      // Collect name on the brief card first; login gate also accepts it.
      setStep("brief");
      return;
    }

    if (decision.captainName && decision.captainName !== captainName) {
      setCaptainName(decision.captainName);
    }

    persistDraft("create_trip", {
      brief: activeBrief,
      captainName: decision.captainName,
      reachedBrief: true,
    });

    if (decision.action === "login") {
      // Allow the auth effect to run create exactly once after OTP / confirm-link.
      authResumeHandled.current = false;
      setBeat(0);
      setStep("login_gate");
      return;
    }

    void finishCreateTrip(activeBrief, decision.captainName, {
      authenticated: true,
    });
  }

  const fade = reduceMotion
    ? undefined
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  useEffect(() => {
    if (step === "login_gate" && !isAuthenticated) markLoginHandoff();
    if (step !== "searching" && step !== "login_gate") return;
    const max =
      step === "login_gate"
        ? LOGIN_THINKING_BEATS.length - 1
        : SEARCH_BEATS.length - 1;
    const timer = window.setInterval(() => {
      setBeat((b) => Math.min(b + 1, max));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [step, isAuthenticated]);

  function persistDraft(
    resumeAction: "create_trip" | "continue_chat",
    overrides?: {
      messages?: TravisChatThreadMessage[];
      profile?: TripProfile;
      brief?: TripBrief | null;
      composer?: string;
      chipSuggestions?: string[];
      captainName?: string;
      reachedBrief?: boolean;
    },
  ) {
    if (savedTripSlug.current) return;
    const snapMessages = overrides?.messages ?? lastSnapshot.current?.messages ?? messages;
    const snapProfile = overrides?.profile ?? lastSnapshot.current?.profile ?? profile;
    lastSnapshot.current = { messages: snapMessages, profile: snapProfile };
    const payload = buildPendingCreateDraft({
        messages: snapMessages,
        profile: snapProfile,
        brief: overrides?.brief !== undefined ? overrides.brief : brief,
        composer: overrides?.composer !== undefined ? overrides.composer : "",
        chipSuggestions: overrides?.chipSuggestions ?? chipSuggestions,
        captainName: overrides?.captainName ?? captainName,
        resumeAction,
        reachedBrief:
          overrides?.reachedBrief ??
          (step === "brief" || step === "login_gate"),
      });
    if (userId) {
      if (!chatDraftId.current) chatDraftId.current = newChatDraftId();
      saveChatDraft(userId, chatDraftId.current, payload);
      return;
    }
    savePendingCreateDraft(payload);
    if (resumeAction === "create_trip") markLoginHandoff();
  }

  async function runTurn(
    nextMessages: TravisChatThreadMessage[],
    nextProfile: TripProfile,
    opts?: { forceApproval?: boolean },
  ) {
    // Guard accidental double-submission (rapid chip taps on iOS).
    if (turnInFlight.current) return;
    turnInFlight.current = true;
    setDrafting(true);
    if (userId) {
      persistDraft("continue_chat", { messages: nextMessages, profile: nextProfile, reachedBrief: false });
    }
    setError(null);
    setTurnError(false);
    try {
      const turn = await callIntakeChat({
        messages: nextMessages,
        profile: nextProfile,
        forceApproval: opts?.forceApproval,
      });
      failedTurn.current = null;
      setProfile(turn.profile);
      setCreditGated(false);

      const nextGuide =
        (turn.areaGuide as AreaGuideWithPhotos | null | undefined) || null;
      const assistantId = `a_${Date.now()}`;
      const assistantMsg: TravisChatThreadMessage = {
        role: "assistant",
        content: turn.assistantMessage,
        id: assistantId,
      };
      setMessages([...nextMessages, assistantMsg]);
      const intakeDateCard = (turn as typeof turn & { dateCard?: TripDateCard }).dateCard;
      if (intakeDateCard) setIntakeDateCards((prev) => ({ ...prev, [assistantId]: intakeDateCard }));
      if (nextGuide) {
        setAreaGuide(nextGuide);
        setAreaGuideMessageId(assistantId);
        setAreaGuidesByMessage((prev) => ({ ...prev, [assistantId]: nextGuide }));
      }
      // Replace chips only after the new assistant reply lands.
      setChipSuggestions(
        Array.isArray(turn.suggestions) ? turn.suggestions.slice(0, 3) : [],
      );

      // Chat confirm (readyToBuild) is the one approval: go straight to the gate.
      // Soft propose only (readyForApproval) shows the trip card for Approve.
      const chatConfirmed = Boolean(turn.readyToBuild && turn.tripBrief);
      const showBrief =
        Boolean(turn.tripBrief) &&
        (turn.readyToBuild || turn.readyForApproval);

      if (chatConfirmed && turn.tripBrief) {
        setChatConfirmed(true);
        setBrief(turn.tripBrief);
        setAreaGuide(null);
        setAreaGuideMessageId(null);
        persistDraft("continue_chat", {
          messages: [...nextMessages, assistantMsg],
          profile: turn.profile,
          brief: turn.tripBrief,
          reachedBrief: true,
        });
        enterTripGate(turn.tripBrief, undefined, { chatConfirmed: true });
        return;
      }

      if (showBrief) {
        setBrief(turn.tripBrief);
        setAreaGuide(null);
        setAreaGuideMessageId(null);
        setStep("brief");
      } else {
        setBrief(turn.tripBrief);
        setStep("chat");
      }

      // Cache conversation + profile/brief so a quit before login can resume.
      // resumeAction stays continue_chat until the traveler approves the card.
      persistDraft("continue_chat", {
        messages: [...nextMessages, assistantMsg],
        profile: turn.profile,
        brief: userId ? turn.tripBrief ?? null : showBrief ? turn.tripBrief ?? null : null,
        chipSuggestions: Array.isArray(turn.suggestions) ? turn.suggestions.slice(0, 3) : [],
        reachedBrief: showBrief,
      });
    } catch (err) {
      console.error("[create] intake turn failed:", err);
      if (err instanceof AnonCreditLimitError) {
        setCreditGated(true);
        persistDraft("continue_chat", {
          messages: nextMessages,
          profile: nextProfile,
        });
        if (!userId) markLoginHandoff();
        setMessages([
          ...nextMessages,
          {
            role: "assistant",
            content: ANON_CREDIT_LIMIT_MESSAGE,
            id: `a_limit_${Date.now()}`,
          },
        ]);
        setStep("chat");
        return;
      }
      // Keep existing suggestion chips visible and offer a clean retry.
      failedTurn.current = {
        messages: nextMessages,
        profile: nextProfile,
        forceApproval: opts?.forceApproval,
      };
      setTurnError(true);
      setStep("chat");
    } finally {
      setDrafting(false);
      turnInFlight.current = false;
    }
  }

  async function retryFailedTurn() {
    const failed = failedTurn.current;
    if (!failed || drafting) return;
    await runTurn(failed.messages, failed.profile, {
      forceApproval: failed.forceApproval,
    });
  }

  async function onComposeSend() {
    const text = raw.trim();
    if (text.length < 8 || drafting || turnInFlight.current) return;
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: text,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [userMsg];
    setMessages(nextMessages);
    setRaw("");
    setComposer("");
    setChipSuggestions([]);
    setAreaGuide(null);
    setAreaGuideMessageId(null);
    setCreditGated(false);
    setTurnError(false);
    failedTurn.current = null;
    setStep("chat");
    await runTurn(nextMessages, createEmptyTripProfile());
  }

  async function onChatSend(textOverride?: string) {
    const text = (textOverride ?? composer).trim();
    if (!text || drafting || creditGated || turnInFlight.current) return;
    // If the prior turn failed, drop the orphaned user message before sending again.
    const baseMessages =
      turnError && messages[messages.length - 1]?.role === "user"
        ? messages.slice(0, -1)
        : messages;
    const userMsg: TravisChatThreadMessage = {
      role: "user",
      content: text,
      id: `u_${Date.now()}`,
    };
    const nextMessages = [...baseMessages, userMsg];
    setMessages(nextMessages);
    setComposer("");
    setTurnError(false);
    failedTurn.current = null;
    // Keep prior chips in state so a failed turn can restore them in the footer.
    await runTurn(nextMessages, profile);
  }

  async function finishCreateTrip(
    activeBrief: TripBrief,
    nameOverride?: string,
    opts?: { authenticated?: boolean; guest?: boolean },
  ) {
    if (createInFlight.current) return;

    // Hard trip gate: name + auth before any create / provider spend.
    const guest = opts?.guest === true || guestMode.current;
    const displayName = resolveCaptainName(nameOverride) || (guest ? "Guest" : "");
    if (!displayName) {
      setBrief(activeBrief);
      // Name is collected on the brief card or login gate (no separate step).
      setStep(isAuthenticated ? "brief" : "login_gate");
      return;
    }
    const authed = guest || opts?.authenticated === true || isAuthenticated;
    if (!authed) {
      persistDraft("create_trip", {
        brief: activeBrief,
        captainName: displayName,
        reachedBrief: true,
      });
      authResumeHandled.current = false;
      setBeat(0);
      setStep("login_gate");
      return;
    }

    createInFlight.current = true;
    setStep("searching");
    setBeat(0);
    setError(null);

    try {
      const itinerarySeed = itinerarySeedFromProfile(activeBrief.profile);
      const destination =
        activeBrief.destination ||
        activeBrief.profile.destination ||
        activeBrief.profile.destinations[0] ||
        "Trip";
      const title =
        activeBrief.title ||
        destination.split(",")[0]!.trim() ||
        "Trip";

      let slug = savedTripSlug.current;
      if (!slug) {
        // 1) Persist brief/card to the real Captain account immediately (no providers).
        const briefRes = await fetch("/api/trips", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(guest && !isAuthenticated ? { asGuest: true } : {}),
            title,
            name: title,
            destination,
            startDate: activeBrief.startDate || null,
            endDate: activeBrief.endDate || null,
            currency: activeBrief.currency || "USD",
            travelers: activeBrief.travelerCount || 1,
            displayName,
            status: "draft",
            metadata: {
              intakeProfile: { ...activeBrief.profile, sharedLinks: (lastSnapshot.current?.profile ?? profile).sharedLinks, webResearch: (lastSnapshot.current?.profile ?? profile).webResearch },
              travisChat: (lastSnapshot.current?.messages ?? messages).slice(-80).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })),
              tripBrief: activeBrief,
              itinerarySlots: itinerarySeed.slots,
              travelerCount: activeBrief.travelerCount,
              source: "intake-chat",
              captainName: displayName,
              briefOnly: true,
            },
            exploreItems: itinerarySeed.exploreItems,
          }),
        });
        const briefJson = (await briefRes.json().catch(() => ({}))) as {
          ok?: boolean;
          trip?: { id?: string; slug?: string; shareCode?: string };
          shareCode?: string;
          error?: string;
          requiresAuth?: boolean;
          code?: string;
        };

        if (briefRes.status === 401 || briefJson.requiresAuth) {
          persistDraft("create_trip", {
            brief: activeBrief,
            captainName: displayName,
            reachedBrief: true,
          });
          setBeat(0);
          setStep("login_gate");
          return;
        }

        if (!briefRes.ok || !briefJson.ok || !briefJson.trip) {
          throw new Error(briefJson.error || "Could not save your trip yet.");
        }

        slug =
          briefJson.shareCode ||
          briefJson.trip.shareCode ||
          briefJson.trip.slug ||
          null;
        if (!slug) throw new Error("Trip saved but missing share code.");
        savedTripSlug.current = slug;

        // Brief is attributed; clear pending draft so abandon still leaves My Trips.
        clearPendingCreateDraft();
        if (userId && chatDraftId.current) deleteChatDraft(userId, chatDraftId.current);
      }

      if ((activeBrief.travelerCount || 1) > 1 && !crewLeft.current) {
        crewHold.current = true;
        setCrewBuild("building");
        setCrewSlug(slug);
      }

      // 2) Provider search only after auth + brief persist.
      const searchMessage = tripBriefToSearchMessage(activeBrief);
      const planRes = await fetch("/api/trips/plan-from-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: searchMessage,
          dateLabel: activeBrief.profile?.dates?.label || "",
          userDateMessages: (lastSnapshot.current?.messages ?? messages)
            .filter((m) => m.role === "user")
            .slice(-80)
            .map((m) => m.content.slice(0, 2000)),
          ...(activeBrief.profile?.prefetchId
            ? { prefetchId: activeBrief.profile.prefetchId, intakeProfile: activeBrief.profile }
            : {}),
          ...(activeBrief.profile?.groupProfile ? { groupProfile: activeBrief.profile.groupProfile } : {}),
          flightType: activeBrief.profile?.flightType,
          flightLegs: activeBrief.profile?.flightLegs,
          cityStops: activeBrief.profile?.cityStops?.map((c) => {
            const area = activeBrief.profile?.cityAreas?.find((a) => a.city.trim().toLowerCase() === c.city.trim().toLowerCase())?.area;
            return area ? { ...c, area } : c;
          }),
          ...(activeBrief.profile?.skippedCategories?.length ? { skippedCategories: activeBrief.profile.skippedCategories } : {}),
          ...(activeBrief.profile?.origins?.length ? { origins: activeBrief.profile.origins } : {}),
          ...(activeBrief.profile?.dates?.flexibility ? { dateFlexibility: activeBrief.profile.dates.flexibility } : {}),
          clientTimeZone:
            typeof Intl !== "undefined"
              ? Intl.DateTimeFormat().resolvedOptions().timeZone
              : undefined,
          currency: activeBrief.currency,
        }),
      });
      const planJson = (await planRes.json().catch(() => ({}))) as Partial<TripPlanSnapshot> & {
        ok?: boolean;
        error?: string;
        message?: string;
        missingFields?: string[];
        code?: string;
        requiresAuth?: boolean;
      };

      if (planRes.status === 401 || planJson.requiresAuth) {
        persistDraft("create_trip", {
          brief: activeBrief,
          captainName: displayName,
          reachedBrief: true,
        });
        setBeat(0);
        setStep("login_gate");
        return;
      }

      if (planRes.status === 429) {
        throw new Error(
          planJson.error ||
            planJson.message ||
            "Search is rate limited. Try again in a moment.",
        );
      }

      if (planRes.status === 402 || planJson.code === ANON_CREDIT_LIMIT_CODE) {
        setCreditGated(true);
        setStep("login_gate");
        return;
      }

      if (!planRes.ok || !planJson.ok || !planJson.plan || !planJson.recommendations) {
        const missing = Array.isArray(planJson.missingFields)
          ? planJson.missingFields.join(", ")
          : "";
        throw new Error(
          planJson.error ||
            (missing
              ? `Still need: ${missing}`
              : "Travis could not search that trip yet."),
        );
      }

      const snapshot: TripPlanSnapshot = {
        plan: planJson.plan,
        recommendations: planJson.recommendations,
        dateMatrix: planJson.dateMatrix || [],
        advocacyHighlights: planJson.advocacyHighlights || [],
      };
      const { plan } = snapshot;

      // 3) Hydrate the saved trip with live inventory (single search pass).
      const patchRes = await fetch(`/api/trips/${encodeURIComponent(slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "planning",
          destination:
            plan.destination.label || plan.destination.raw || destination,
          startDate: plan.dates.anchorDepart,
          endDate: plan.dates.anchorReturn,
          currency: activeBrief.currency || plan.currency,
          travelers: activeBrief.travelerCount || plan.party?.travelers,
          plan: snapshot.plan,
          recommendations: snapshot.recommendations,
          dateMatrix: snapshot.dateMatrix,
          advocacyHighlights: snapshot.advocacyHighlights,
        }),
      });
      const patchJson = (await patchRes.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!patchRes.ok || patchJson.ok === false) {
        throw new Error(
          patchJson.error || "Could not load live inventory onto your trip.",
        );
      }

      if (intakeDateView) {
        try {
          sessionStorage.setItem("travis:intake-date-view:" + slug, JSON.stringify(intakeDateView));
        } catch {
          // The trip still opens on its anchor dates.
        }
      }
      if (crewHold.current && !crewLeft.current) {
        setCrewBuild("ready");
        return;
      }
      if (crewHold.current && crewLeft.current) {
        window.location.assign(`/t/${encodeURIComponent(slug)}`);
        return;
      }
      window.location.assign(`/t/${encodeURIComponent(slug)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      if (crewHold.current && !crewLeft.current) setCrewBuild("error");
      setStep("error");
    } finally {
      createInFlight.current = false;
    }
  }

  async function onApproveAndSearch() {
    if (!brief || drafting) return;
    const name = resolveCaptainName();
    if (guestMode.current) {
      void finishCreateTrip(brief, name, { guest: true });
      return;
    }
    if (!name && !isAuthenticated && GUEST_CREATE_ENABLED) {
      persistDraft("create_trip", { brief, reachedBrief: true });
      authResumeHandled.current = false;
      setBeat(0);
      setStep("login_gate");
      return;
    }
    if (!name) {
      // Keep them on the card with the name field visible.
      setStep("brief");
      return;
    }
    enterTripGate(brief, name);
  }

  function applyDraftToUi(draft: {
    messages: { role: "user" | "assistant"; content: string; id?: string }[];
    profile: TripProfile;
    brief: TripBrief | null;
    composer?: string;
    chipSuggestions?: string[];
    captainName?: string;
  }) {
    const restored = draft.messages.map((m, i) => ({
      role: m.role,
      content: m.content,
      id: m.id || `restored_${i}`,
    }));
    setMessages(restored);
    lastSnapshot.current = { messages: restored, profile: draft.profile };
    setProfile(draft.profile);
    setBrief(draft.brief);
    const lastUser = [...draft.messages].reverse().find((m) => m.role === "user");
    const restoredComposer =
      draft.composer && draft.composer.trim() !== (lastUser?.content || "").trim()
        ? draft.composer
        : "";
    setComposer(restoredComposer);
    setChipSuggestions(draft.chipSuggestions || []);
    if (draft.captainName) setCaptainName(draft.captainName);
    setCreditGated(false);
  }

  // Restore cached intake after session resolves.
  // Signed-out return: peek chat + trip card only (no provider/create fetches).
  // Signed-in return (OTP in-place OR confirm-link new tab via localStorage):
  // one place starts creation exactly once when authenticated.
  useEffect(() => {
    if (sessionPending) return;

    if (!isAuthenticated) {
      // A new visit always starts a fresh chat.
      if (!draftUiRestored.current) {
        draftUiRestored.current = true;
        clearPendingCreateDraft();
        takeLoginHandoff();
      }
      return;
    }

    // In-place OTP path: createAfterAuthRef is set from onAuthenticated.
    const queued = createAfterAuthRef.current;
    if (queued) {
      createAfterAuthRef.current = null;
      authResumeHandled.current = true;
      clearPendingCreateDraft();
      if (queued.name) setCaptainName(queued.name);
      void finishCreateTrip(queued.brief, queued.name, {
        authenticated: true,
      });
      return;
    }

    if (authResumeHandled.current) return;
    authResumeHandled.current = true;

    const sessionName = sessionNamePrefill();
    if (sessionName && !isUsableCaptainName(captainName)) {
      setCaptainName(sessionName);
    }

    const resumeFromDraft = (draft: {
      messages: { role: "user" | "assistant"; content: string; id?: string }[];
      profile: TripProfile;
      brief: TripBrief | null;
      composer?: string;
      chipSuggestions?: string[];
      captainName?: string;
      resumeAction: "create_trip" | "continue_chat";
      reachedBrief?: boolean;
    }) => {
      if (draftUiRestored.current && !lastSnapshot.current) return;
      if (!draftUiRestored.current) {
        draftUiRestored.current = true;
        applyDraftToUi(draft);
      }
      if (userId && draft.messages.length) {
        if (!chatDraftId.current) chatDraftId.current = newChatDraftId();
        saveChatDraft(userId, chatDraftId.current, buildPendingCreateDraft(draft));
      }

      const auto = shouldAutoCreateAfterAuth({
        isAuthenticated: true,
        resumeAction: draft.resumeAction,
        hasBrief: Boolean(draft.brief),
        captainName: draft.captainName || captainName,
        sessionName: accountName(),
      });

      if (auto.create && draft.brief) {
        if (auto.captainName) setCaptainName(auto.captainName);
        void finishCreateTrip(draft.brief, auto.captainName, {
          authenticated: true,
        });
        return;
      }

      if (auto.needName && draft.brief) {
        setBrief(draft.brief);
        setStep("login_gate");
        return;
      }

      if (draft.reachedBrief && draft.brief) {
        setStep("brief");
      } else if (draft.messages.length > 0) {
        setStep("chat");
      }
    };

    // Confirm-link / new-tab / cross-device path: prefer localStorage, else fetch server-side draft keyed by verified email.
    if (resumeDraftId && userId) {
      clearPendingCreateDraft();
      takeLoginHandoff();
      const saved = loadChatDraft(userId, resumeDraftId);
      if (saved) {
        draftUiRestored.current = true;
        const last = saved.messages[saved.messages.length - 1];
        const orphan = last?.role === "user";
        const kept = orphan ? saved.messages.slice(0, -1) : saved.messages;
        if (kept.length === 0) {
          setRaw(last?.content || "");
          return;
        }
        applyDraftToUi({ ...saved, messages: kept, composer: orphan ? last.content : saved.composer });
        setStep(saved.reachedBrief && saved.brief ? "brief" : "chat");
      }
      return;
    }
    if (startFresh && !lastSnapshot.current) {
      clearPendingCreateDraft();
      takeLoginHandoff();
      fetch("/api/trips/intake-draft", { method: "DELETE" }).catch(() => {});
      return;
    }

    const handoff = takeLoginHandoff();
    const localResume = consumePendingCreateDraft();
    if (localResume && handoff) {
      fetch("/api/trips/intake-draft", { method: "DELETE" }).catch(() => {});
      resumeFromDraft(localResume.draft);
      return;
    }

    void fetch("/api/trips/intake-draft?consume=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.ok && json.draft) {
          resumeFromDraft(json.draft);
        }
      })
      .catch(() => {});
    // finishCreateTrip is stable enough for post-login resume; omit from deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, sessionPending]);

  if (!ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === "assistant");

  return (
    <div className="app-signin-shell create-trip-flow flex h-[100dvh] min-h-[100dvh] flex-col overflow-hidden px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-5 sm:px-6">
      <div className="mx-auto flex h-full min-h-0 w-full max-w-[440px] flex-1 flex-col lg:max-w-[480px] lg:pt-8">
        <button
          type="button"
          className="mb-4 self-start text-[15px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
          onClick={() => {
            if (step === "login_gate") {
              setStep(chatConfirmed ? "chat" : "brief");
              return;
            }
            if (step === "brief") {
              setStep("chat");
              return;
            }
            if ((step === "chat" || step === "error") && userId) {
              window.location.assign("/app");
              return;
            }
            if (step === "chat" || step === "error") {
              lastSnapshot.current = null;
              clearPendingCreateDraft();
              takeLoginHandoff();
              setStep("compose");
              setMessages([]);
              setProfile(createEmptyTripProfile());
              setBrief(null);
              setChipSuggestions([]);
              setAreaGuide(null);
              setAreaGuideMessageId(null);
              setCreditGated(false);
              setError(null);
              return;
            }
            router.push("/app");
          }}
        >
          ← Back
        </button>

        {step === "compose" && (
          <motion.div
            className="flex flex-1 flex-col"
            {...(fade || {})}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <TravisChatHero
              headline="Tell Travis the trip"
              subtitle="Chat like you would with a sharp travel friend. We'll shape the brief together."
              value={raw}
              onChange={setRaw}
              onSend={() => void onComposeSend()}
              starters={STARTERS}
            />
          </motion.div>
        )}

        {step === "chat" && (
          <motion.div
            className="flex min-h-0 flex-1 flex-col"
            {...(fade || {})}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            <TravisChatThread
              messages={messages.map((m) =>
                m.id && m.role === "assistant" && intakeDateCards[m.id]
                  ? {
                      ...m,
                      inlineCard: (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {intakeDateCards[m.id]!.options.map((option, index) => {
                            const selected = intakeDateView
                              ? intakeDateView.depart === option.depart && intakeDateView.return === option.return
                              : index === 0;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setIntakeDateView({ id: option.id, depart: option.depart, return: option.return })}
                                className="rounded-full border px-3 py-1.5 text-[13px] font-semibold"
                                style={{
                                  borderColor: option.cheapest ? "#19C76B" : "var(--line, rgba(128,128,128,.3))",
                                  background: selected ? "var(--foreground)" : option.cheapest ? "rgba(25,199,107,.14)" : "var(--card)",
                                  color: selected ? "var(--background)" : "var(--foreground)",
                                }}
                              >
                                {option.label}{option.delta ? " · " + option.delta : ""}
                              </button>
                            );
                          })}
                        </div>
                      ),
                    }
                  : m.id &&
                ((m.id === areaGuideMessageId && areaGuide) || areaGuidesByMessage[m.id]) &&
                m.role === "assistant"
                  ? {
                      ...m,
                      inlineCard: (
                        <AreaGuideCard
                          guide={areaGuidesByMessage[m.id] || areaGuide!}
                          disabled={drafting || creditGated}
                          onSelectArea={(areaName) => {
                            const g = (m.id && areaGuidesByMessage[m.id]) || areaGuide;
                            const multi = (profile.cityStops?.length || 0) >= 2;
                            void onChatSend(multi && g?.city ? `Base us in ${areaName} in ${g.city}` : `Base us in ${areaName}`);
                          }}
                          onTakeTheLead={() => {
                            void onChatSend("You take the lead");
                          }}
                        />
                      ),
                    }
                  : m,
              )}
              drafting={drafting}
              composerValue={composer}
              onComposerChange={setComposer}
              onSendMessage={() => void onChatSend()}
              onWidgetSubmit={() => undefined}
              composerPlaceholder={
                creditGated ? "Log in to continue" : "Reply to Travis"
              }
              footer={
                creditGated ? (
                  <AnonCreditGateCard
                    onLoginClick={() => {
                      persistDraft("continue_chat");
                      markLoginHandoff();
                    }}
                  />
                ) : drafting ? null : (
                  <div className="flex w-full flex-col gap-2">
                    {turnError ? (
                      <div
                        role="alert"
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-[14px] text-[var(--foreground)]"
                      >
                        <span>Can&apos;t connect right now. Check your connection and try again.</span>
                        <button
                          type="button"
                          onClick={() => void retryFailedTurn()}
                          className="shrink-0 font-semibold underline underline-offset-2 transition hover:opacity-80"
                        >
                          Try again
                        </button>
                      </div>
                    ) : null}
                    {chipSuggestions.length ? (
                      <div
                        className="flex flex-wrap gap-2"
                        aria-label="Quick replies"
                      >
                        {chipSuggestions.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            disabled={turnError}
                            onClick={() => void onChatSend(chip)}
                            className="rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[13px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))] disabled:cursor-not-allowed travis-disabled-control"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    ) : brief && !turnError ? (
                      <button
                        type="button"
                        className="w-full text-center text-[13px] font-semibold text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
                        onClick={() => {
                          setStep("brief");
                        }}
                      >
                        Show trip brief
                      </button>
                    ) : null}
                  </div>
                )
              }
            />
          </motion.div>
        )}

        {step === "brief" && brief && (
          <motion.div
            className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pb-4"
            {...(fade || {})}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            {lastAssistant ? (
              <TravisChatBubble
                role="assistant"
                content={lastAssistant.content}
                expression="celebrating"
              />
            ) : null}
            <TripBriefApprovalCard
              brief={brief}
              captainName={captainName || sessionNamePrefill()}
              onCaptainNameChange={setCaptainName}
              showNameField={!sessionNamePrefill()}
              onApprove={() => void onApproveAndSearch()}
              onKeepTweaking={() => setStep("chat")}
            />
          </motion.div>
        )}

        {step === "login_gate" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-4">
          <div className="my-auto">
          <CreateLoginGate
            onGuest={
              GUEST_CREATE_ENABLED && brief
                ? (name) => {
                    guestMode.current = true;
                    takeLoginHandoff();
                    void finishCreateTrip(brief, name, { guest: true });
                  }
                : undefined
            }
            summary={
              brief
                ? {
                    title: brief.title,
                    detail: [brief.route, brief.datesLabel, brief.travelersLabel].filter(Boolean).join(" · "),
                  }
                : undefined
            }
            thinkingLabel={
              LOGIN_THINKING_BEATS[beat] || "Travis is thinking…"
            }
            resumeAction="create_trip"
            captainName={captainName || sessionNamePrefill()}
            onCaptainNameChange={setCaptainName}
            requireName={!sessionNamePrefill()}
            onAuthenticated={(payload) => {
              // Do NOT call finishCreateTrip here: isAuthenticated may still be
              // false in this render. Queue create for the session effect.
              if (!brief) {
                setStep("brief");
                return;
              }
              const name = pickCaptainName({
                captainName: payload?.captainName || captainName,
                sessionName: session?.user?.name,
              });
              if (!name) {
                setStep("login_gate");
                return;
              }
              setCaptainName(name);
              persistDraft("create_trip", {
                brief,
                captainName: name,
                reachedBrief: true,
              });
              createAfterAuthRef.current = { brief, name };
              authResumeHandled.current = false;
              setBeat(0);
              setStep("searching");
            }}
          />
          </div>
          </div>
        )}

        {crewSlug && (step === "searching" || step === "error") ? (
          <CrewInviteStep
            slug={crewSlug}
            buildState={crewBuild}
            buildLabel={SEARCH_BEATS[beat]}
            onContinue={() => {
              crewLeft.current = true;
              if (crewBuild === "ready") window.location.assign(`/t/${encodeURIComponent(crewSlug)}`);
              else if (crewBuild === "error") {
                crewHold.current = false;
                setCrewSlug(null);
              }
            }}
          />
        ) : step === "searching" && (
          <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
            <Travis size={96} expression="thinking" pose="cruise" />
            <p className="mt-5 font-display text-xl font-bold tracking-tight">
              {SEARCH_BEATS[beat]}
            </p>
            <p className="mt-2 max-w-xs text-sm text-[var(--muted-foreground)]">
              Saving your trip, then live flights, stays, and dates.
            </p>
          </div>
        )}

        {step === "error" && (
          <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 text-center">
            <Travis size={88} expression="thinking" pose="hover" />
            <p className="font-display text-xl font-bold tracking-tight">
              Search hit a snag
            </p>
            <p className="max-w-sm text-sm text-[var(--muted-foreground)]">
              {error || "Try tweaking the brief and searching again."}
            </p>
            <div className="flex w-full max-w-sm flex-col gap-2">
              <button
                type="button"
                className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12]"
                onClick={() => void onApproveAndSearch()}
              >
                Try again
              </button>
              <button
                type="button"
                className="flex h-11 w-full items-center justify-center rounded-2xl border border-[var(--border)] text-[14px] font-semibold"
                onClick={() => setStep("brief")}
              >
                Back to brief
              </button>
            </div>
          </div>
        )}
      </div>
      {step === "compose" || step === "chat" ? (
        <a
          href="/demo/madrid/chat"
          className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-40 inline-flex items-center gap-1.5 rounded-full bg-[#FFDA55] px-3.5 py-2 text-[13px] font-bold text-[#171921] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:brightness-105 active:scale-[0.98]"
        >
          See the Madrid demo
          <span aria-hidden>&rsaquo;</span>
        </a>
      ) : null}
      <span className="sr-only">{reactId}</span>
    </div>
  );
}
