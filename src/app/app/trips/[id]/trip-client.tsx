"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { DeskRail, type DeskRailItem, type DeskRailLink } from "@/components/app/DeskRail";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { ShareCodePanel } from "@/components/app/ShareCodePanel";
import { Travis, TravisFab } from "@/components/travis/Travis";
import {
  BookingCheckoutSheet,
  openBookingCheckout,
} from "@/components/booking/BookingCheckoutSheet";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";
import { useDemoStore } from "@/lib/demo-store";
import { computeBalances, simplifyDebts, formatMoney } from "@/lib/finance";
import { useBodyScrollLock } from "@/lib/scroll-lock";
import { shareUrlForCode } from "@/lib/share-code";
import { tripWorkspacePath } from "@/lib/trip-project";
import type { TripOption, VoteValue } from "@/lib/types";
import { guideBadgeFromOption } from "@/lib/guide-import";

type Tab = "overview" | "discover" | "plan" | "tab" | "crew";

const TAB_TO_RAIL: Record<Tab, string> = {
  overview: "overview",
  discover: "explore",
  plan: "plan",
  tab: "tab",
  crew: "votes",
};

function todayISODate() {
  const n = new Date();
  return (
    n.getFullYear() +
    "-" +
    String(n.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(n.getDate()).padStart(2, "0")
  );
}

function dayDiffISO(fromISO: string, toISO: string) {
  const [fy, fm, fd] = fromISO.split("-").map(Number);
  const [ty, tm, td] = toISO.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86400000);
}

function tripCountdownLabel(startDate?: string, endDate?: string) {
  if (!startDate || !endDate) return { phase: "upcoming" as const, label: "Dates TBD" };
  const today = todayISODate();
  if (today < startDate) {
    const days = dayDiffISO(today, startDate);
    if (days <= 0) return { phase: "upcoming" as const, label: "Starts today" };
    if (days === 1) return { phase: "upcoming" as const, label: "Starts tomorrow" };
    if (days < 14) return { phase: "upcoming" as const, label: `Starts in ${days}d` };
    return { phase: "upcoming" as const, label: `In ${days} days` };
  }
  if (today <= endDate) {
    const left = dayDiffISO(today, endDate);
    if (left <= 0) return { phase: "active" as const, label: "Active · Ends today" };
    if (left === 1) return { phase: "active" as const, label: "Active · Ending tomorrow" };
    return { phase: "active" as const, label: `Active · Ending in ${left} days` };
  }
  const ago = dayDiffISO(endDate, today);
  return {
    phase: "past" as const,
    label: ago === 1 ? "Ended yesterday" : `${ago} days ago`,
  };
}

function formatTripRange(startDate?: string, endDate?: string) {
  if (!startDate || !endDate) return "Dates TBD";
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}

function useVisualViewportPin(
  active: boolean,
  ref: RefObject<HTMLElement | null>,
  onViewportShrink?: () => void,
) {
  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    let lastHeight: number | null = null;

    const sync = () => {
      if (window.matchMedia("(min-width: 1024px)").matches) {
        el.style.top = "";
        el.style.height = "";
        el.style.left = "";
        el.style.right = "";
        lastHeight = null;
        return;
      }
      const vv = window.visualViewport;
      const top = vv ? vv.offsetTop : 0;
      const height = vv && vv.height > 0 ? vv.height : null;
      el.style.position = "fixed";
      el.style.left = "0";
      el.style.right = "0";
      el.style.top = `${top}px`;
      el.style.height = height != null ? `${height}px` : "100dvh";
      if (height != null) {
        if (lastHeight != null && height < lastHeight - 24) {
          onViewportShrink?.();
        }
        lastHeight = height;
      }
    };

    sync();
    const vv = window.visualViewport;
    window.addEventListener("resize", sync);
    vv?.addEventListener("resize", sync);
    vv?.addEventListener("scroll", sync);
    return () => {
      window.removeEventListener("resize", sync);
      vv?.removeEventListener("resize", sync);
      vv?.removeEventListener("scroll", sync);
      el.style.top = "";
      el.style.height = "";
      el.style.left = "";
      el.style.right = "";
    };
  }, [active, ref, onViewportShrink]);
}

function useAssistantTouchGuard(active: boolean, shellRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!active) return;
    const onTouchMove = (e: TouchEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) {
        e.preventDefault();
        return;
      }
      if (t.closest("[data-assistant-scroll]")) return;
      // Only guard while the event is inside the assistant shell
      const shell = shellRef.current;
      if (shell && !shell.contains(t)) return;
      e.preventDefault();
    };
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => document.removeEventListener("touchmove", onTouchMove);
  }, [active, shellRef]);
}

export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const api = useDemoStore();
  const trip = api.getTrip(id);
  const members = api.getMembers(id);
  const options = api.getOptions(id);
  const votes = api.getVotes(id);
  const expenses = api.getExpenses(id);
  const settlements = api.getSettlements(id);
  const invite = api.getInvite(id);
  const [tab, setTab] = useState<Tab>("overview");
  const [prevTab, setPrevTab] = useState<Tab>("discover");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "flight" | "stay" | "activity">("all");
  const [actSub, setActSub] = useState<"all" | "food" | "do" | "guides">("all");
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [expDesc, setExpDesc] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [highlightOptionId, setHighlightOptionId] = useState<string | null>(null);
  const assistantShellRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatStickToBottomRef = useRef(true);

  const scrollChatToBottom = useCallback((force = false) => {
    const el = chatScrollRef.current;
    if (!el) return;
    const nearBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight <= 96;
    if (!force && !chatStickToBottomRef.current && !nearBottom) return;
    chatStickToBottomRef.current = true;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: reduce ? "auto" : "smooth",
      });
    } catch {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const focusChatInput = useCallback(() => {
    const input = chatInputRef.current;
    if (!input) return;
    try {
      input.focus({ preventScroll: true });
    } catch {
      input.focus();
    }
  }, []);

  const openAssistant = useCallback(() => {
    // Drawer stays mounted; show it before focus so iOS opens the keyboard in-gesture
    const shell = assistantShellRef.current;
    if (shell) {
      shell.classList.remove("hidden");
      shell.setAttribute("aria-hidden", "false");
    }
    setAssistantOpen(true);
    focusChatInput();
  }, [focusChatInput]);

  const onChatViewportShrink = useCallback(() => {
    scrollChatToBottom(true);
  }, [scrollChatToBottom]);

  useBodyScrollLock(assistantOpen);
  useVisualViewportPin(assistantOpen, assistantShellRef, onChatViewportShrink);
  useAssistantTouchGuard(assistantOpen, assistantShellRef);

  const me = members.find((m) => m.userId === api.currentUser?.id);
  const messages = me ? api.getAssistantMessages(id, me.id) : [];

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const onScroll = () => {
      chatStickToBottomRef.current =
        el.scrollHeight - el.scrollTop - el.clientHeight <= 96;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [assistantOpen]);

  useEffect(() => {
    if (!assistantOpen) return;
    scrollChatToBottom(true);
  }, [assistantOpen, messages.length, scrollChatToBottom]);
  const isOwner = trip?.ownerId === api.currentUser?.id;

  const balances = useMemo(
    () => computeBalances(members.map((m) => m.id), expenses, settlements),
    [members, expenses, settlements],
  );
  const debts = useMemo(() => simplifyDebts(balances), [balances]);

  const filtered = options.filter((o) => {
    if (filter === "all") return true;
    if (filter === "activity") {
      if (actSub === "guides") {
        return (
          (o.type === "restaurant" || o.type === "activity") &&
          !!guideBadgeFromOption(o)
        );
      }
      if (actSub === "food") return o.type === "restaurant";
      if (actSub === "do") return o.type === "activity";
      return o.type === "restaurant" || o.type === "activity";
    }
    return o.type === filter;
  });

  if (!api.ready) {
    return <TravisBrandSplash className="min-h-dvh w-full" />;
  }

  if (!trip) {
    return (
      <div className="travis-shell grid min-h-dvh place-items-center px-5">
        <GlassCard className="p-6 text-center" surface="frosted">
          <p className="font-semibold">Trip not found</p>
          <GlassButton className="mt-4" onClick={() => router.push("/app")}>
            Back
          </GlassButton>
        </GlassCard>
      </div>
    );
  }

  // Taste-first: never gate the trip workspace behind auth. Unsigned visitors
  // can explore; optional sign-in lives on /app/auth.
  if (!api.currentUser && trip.shareCode) {
    router.replace(tripWorkspacePath(trip));
    return null;
  }

  const memberName = (mid: string) =>
    members.find((m) => m.id === mid)?.displayName || "Someone";

  function voteTally(optionId: string) {
    const related = votes.filter((v) => v.targetId === optionId);
    return {
      yes: related.filter((v) => v.value === "yes").length,
      maybe: related.filter((v) => v.value === "maybe").length,
      no: related.filter((v) => v.value === "no").length,
      mine: related.find((v) => v.memberId === me?.id)?.value,
    };
  }

  function cast(optionId: string, value: VoteValue) {
    if (!me) return;
    api.castVote(id, optionId, me.id, value);
  }

  const shareCode = trip.shareCode;
  const shortShareUrl =
    typeof window !== "undefined" && shareCode
      ? shareUrlForCode(shareCode, window.location.origin)
      : shareCode
        ? shareUrlForCode(shareCode)
        : "";

  const missions = me ? api.getMissions(id, me.id) : [];
  const countdown = tripCountdownLabel(trip.startDate, trip.endDate);
  const votedMemberIds = new Set(votes.map((v) => v.memberId));
  const pendingVoters = members.filter((m) => !votedMemberIds.has(m.id));
  const leadingByType = (type: TripOption["type"]) =>
    options
      .filter((o) => o.type === type)
      .map((o) => ({ o, yes: voteTally(o.id).yes }))
      .sort((a, b) => b.yes - a.yes)[0];
  const leadFlight = leadingByType("flight");
  const leadStay = leadingByType("stay");

  function goTab(next: Tab) {
    if (tab !== "overview" && next === "overview") setPrevTab(tab);
    else if (next !== "overview") setPrevTab(next);
    setTab(next);
  }

  function toggleOverviewFromTravis() {
    if (tab === "overview") goTab(prevTab === "overview" ? "discover" : prevTab);
    else goTab("overview");
  }

  const railItems: DeskRailItem[] = [
    {
      id: "overview",
      label: "Overview",
      icon: "overview",
      onClick: () => goTab("overview"),
    },
    {
      id: "explore",
      label: "Explore",
      icon: "explore",
      onClick: () => goTab("discover"),
    },
    {
      id: "plan",
      label: "Plan",
      icon: "plan",
      onClick: () => goTab("plan"),
    },
    {
      id: "tab",
      label: "Tab",
      icon: "tab",
      onClick: () => goTab("tab"),
    },
    {
      id: "votes",
      label: "Votes",
      icon: "votes",
      onClick: () => goTab("crew"),
    },
    {
      id: "trips",
      label: "My Trips",
      shortLabel: "Trips",
      icon: "trips",
      href: "/app",
    },
  ];

  const railLinks: DeskRailLink[] = [
    {
      id: "invite",
      label: "Invite",
      icon: "invite",
      onClick: () => {
        if (shortShareUrl) {
          void navigator.clipboard.writeText(shortShareUrl);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        }
        setShareOpen(true);
      },
    },
    {
      id: "settings",
      label: "Settings",
      icon: "settings",
      href: "/app/auth",
    },
    {
      id: "help",
      label: "Help",
      icon: "help",
      onClick: () => openAssistant(),
    },
    { id: "terms", label: "Terms", href: "/terms", icon: "terms", external: true },
    { id: "privacy", label: "Privacy", href: "/privacy", icon: "privacy", external: true },
  ];

  return (
    <div className="travis-shell desk-rail-shell pb-28 pt-4 lg:pb-12 lg:pt-6">
      <DeskRail items={railItems} activeId={TAB_TO_RAIL[tab]} links={railLinks} />
      <div className="app-desktop-frame px-4 sm:px-6 lg:px-8 xl:px-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <Link href="/app" className="text-sm font-semibold text-[var(--muted-foreground)] lg:hidden">
            ← Trips
          </Link>
          <div className="mt-2 flex items-start gap-3 lg:mt-0 lg:gap-4">
            <button
              type="button"
              className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl lg:hidden transition ${
                tab === "overview"
                  ? "ring-2 ring-[color-mix(in_srgb,#19C76B_70%,transparent)] ring-offset-2 ring-offset-[var(--background)]"
                  : ""
              }`}
              style={{
                background: "linear-gradient(145deg, #19C76B, #073B30)",
              }}
              aria-label="Overview"
              aria-pressed={tab === "overview"}
              onClick={toggleOverviewFromTravis}
            >
              <Travis size={36} expression="idle" color="#FFDA55" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h1 className="font-display text-xl font-bold leading-tight lg:text-3xl">{trip.name}</h1>
                <span className="text-[13px] font-medium text-[var(--muted-foreground)]">
                  {countdown.label}
                </span>
              </div>
              <p className="text-sm text-[var(--muted-foreground)] lg:text-base">
                {trip.destination}
                {trip.startDate && trip.endDate
                  ? ` · ${formatTripRange(trip.startDate, trip.endDate)}`
                  : trip.vibe
                    ? ` · ${trip.vibe}`
                    : ""}
              </p>
            </div>
          </div>
        </div>
        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          <a
            href="/plan/index.html"
            className="inline-flex h-10 items-center rounded-full bg-[#19C76B] px-4 text-sm font-bold text-[#071A12] transition hover:brightness-105"
          >
            Open planner
          </a>
          <Link
            href="/app"
            className="inline-flex h-10 items-center rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold"
          >
            All trips
          </Link>
        </div>

        {(shareOpen || isOwner) && shareCode && (
          <GlassCard className="mt-2 w-full space-y-3 p-4 lg:mt-4 lg:max-w-xl" surface="frosted">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--travis-green)]">
                Share trip
              </p>
              {shareOpen && (
                <button
                  type="button"
                  className="text-xs font-semibold text-[var(--muted-foreground)]"
                  onClick={() => setShareOpen(false)}
                >
                  Close
                </button>
              )}
            </div>
            <ShareCodePanel shareCode={shareCode} tripName={trip.name} />
            {isOwner && invite && (
              <button
                type="button"
                className="text-xs font-semibold text-[var(--sky)]"
                onClick={() => api.rotateInvite(id)}
              >
                Rotate legacy invite token
              </button>
            )}
            {copied && (
              <p className="text-xs font-semibold text-[var(--travis-green)]">Copied!</p>
            )}
          </GlassCard>
        )}
      </header>

      <div className="mt-5 lg:hidden">
        <GlassTabs
          aria-label="Trip sections"
          options={[
            { value: "overview", label: "Overview" },
            { value: "discover", label: "Explore" },
            { value: "plan", label: "Plan" },
            { value: "tab", label: "Tab" },
            { value: "crew", label: "Members" },
          ]}
          value={tab}
          onValueChange={(v) => goTab(v as Tab)}
          className="w-full"
        />
      </div>

      <main className="mt-4 lg:mt-8">
        {tab === "discover" && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["all", "All"],
                  ["flight", "Flights"],
                  ["stay", "Stays"],
                  ["activity", "Activities"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setFilter(k);
                    if (k === "activity") setActSub("all");
                  }}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                    filter === k
                      ? "bg-[#19C76B] text-[#071A12]"
                      : "bg-[var(--card)]/80 text-[var(--foreground)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {filter === "activity" ? (
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["all", "All"],
                    ["food", "Food"],
                    ["do", "Experiences"],
                    ["guides", "From guides"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setActSub(k)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                      actSub === k
                        ? "bg-[#19C76B] text-[#071A12]"
                        : "bg-[var(--card)]/80 text-[var(--foreground)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6 xl:grid-cols-3">
            {filtered.map((opt) => {
              const tally = voteTally(opt.id);
              return (
                <GlassCard
                  key={opt.id}
                  id={`opt-${opt.id}`}
                  className={`p-4 ${highlightOptionId === opt.id ? "ring-2 ring-[var(--travis-green)]" : ""}`}
                  surface="frosted"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)]">
                        {opt.type}
                      </p>
                      {guideBadgeFromOption(opt) ? (
                        <span className="mt-1 inline-flex max-w-full truncate rounded-full border border-[color-mix(in_srgb,var(--travis-green)_35%,transparent)] bg-[color-mix(in_srgb,var(--travis-green)_14%,transparent)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--deep-forest)]">
                          {guideBadgeFromOption(opt)}
                        </span>
                      ) : null}
                      <h3 className="font-display font-bold">{opt.title}</h3>
                      {opt.subtitle && (
                        <p className="text-sm text-[var(--muted-foreground)]">{opt.subtitle}</p>
                      )}
                      {opt.priceAmount != null && (
                        <p className="mt-1 text-sm font-semibold text-[var(--travis-green)]">
                          {formatMoney(Math.round(opt.priceAmount * 100), opt.priceCurrency || trip.currency)}
                          {opt.pricePerPerson ? " / person" : " total"}
                        </p>
                      )}
                    </div>
                    <div className="text-right text-xs text-[var(--muted-foreground)]">
                      <div>👍 {tally.yes}</div>
                      <div>🤔 {tally.maybe}</div>
                      <div>👎 {tally.no}</div>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    {(
                      [
                        ["yes", "Yes", "vote-yes"],
                        ["maybe", "Maybe", "vote-maybe"],
                        ["no", "No", "vote-no"],
                      ] as const
                    ).map(([value, label, cls]) => (
                      <button
                        key={value}
                        type="button"
                        disabled={!me}
                        onClick={() => cast(opt.id, value)}
                        className={`flex-1 rounded-xl py-2 text-sm font-bold ${cls} ${
                          tally.mine === value ? "ring-2 ring-[var(--deep-forest)]" : ""
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {(opt.type === "flight" || opt.type === "stay") &&
                  /^[0-9a-f-]{36}$/i.test(opt.id) ? (
                    <button
                      type="button"
                      className="mt-2 w-full rounded-xl py-2 text-sm font-bold text-[#073B30] underline-offset-2 hover:underline"
                      onClick={() =>
                        openBookingCheckout({
                          tripId: trip.id,
                          exploreItemId: opt.id,
                          title: opt.title,
                          bookingType: opt.type,
                        })
                      }
                    >
                      Book with Travis
                    </button>
                  ) : null}
                </GlassCard>
              );
            })}
            </div>
          </div>
        )}

        {(tab === "overview" || tab === "plan") && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(280px,0.95fr)] lg:items-start lg:gap-8">
            <div className="space-y-4">
              <GlassCard className="p-5" surface="frosted">
                <h3 className="font-display font-bold">{tab === "overview" ? "Summary" : "Plan"}</h3>
                <ul className="mt-4 space-y-1">
                  {options
                    .filter((o) => voteTally(o.id).yes > 0)
                    .sort((a, b) => voteTally(b.id).yes - voteTally(a.id).yes)
                    .slice(0, 5)
                    .map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,transparent)]"
                          onClick={() => goTab("discover")}
                        >
                          <span className="text-sm font-semibold">{o.title}</span>
                          <span className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                            {voteTally(o.id).yes} yes
                            <span aria-hidden>›</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  {options.every((o) => voteTally(o.id).yes === 0) && (
                    <li className="px-3 py-2 text-sm text-[var(--muted-foreground)]">
                      No votes yet
                    </li>
                  )}
                </ul>
              </GlassCard>

              {me && missions.length > 0 && (
                <GlassCard className="p-5" surface="frosted">
                  <h3 className="font-display font-bold">Missions</h3>
                  <ul className="mt-3 space-y-2">
                    {missions.map((m) => (
                      <li
                        key={m.id}
                        className="flex items-center justify-between text-sm"
                      >
                        <span>
                          {m.status === "done" ? "✓ " : "○ "}
                          {m.label}
                        </span>
                        <span className="text-[var(--muted-foreground)]">+{m.points}</span>
                      </li>
                    ))}
                  </ul>
                </GlassCard>
              )}
            </div>

            <aside className="space-y-4 lg:sticky lg:top-6">
              <GlassCard className="p-5" surface="frosted">
                <h3 className="font-display font-bold">Dates</h3>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  {trip.destination}
                  {trip.startDate && trip.endDate
                    ? ` · ${formatTripRange(trip.startDate, trip.endDate)}`
                    : ""}
                </p>
              </GlassCard>

              <GlassCard className="p-5" surface="frosted">
                <h3 className="font-display font-bold">Votes</h3>
                <ul className="mt-3 space-y-1">
                  <li>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,transparent)]"
                      onClick={() => goTab("discover")}
                    >
                      <span className="font-semibold">
                        Flight · {leadFlight && leadFlight.yes > 0 ? leadFlight.o.title : "No lead"}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                        {leadFlight && leadFlight.yes > 0 ? `${leadFlight.yes} yes` : ""}
                        <span aria-hidden>›</span>
                      </span>
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,transparent)]"
                      onClick={() => goTab("discover")}
                    >
                      <span className="font-semibold">
                        Stay · {leadStay && leadStay.yes > 0 ? leadStay.o.title : "No lead"}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                        {leadStay && leadStay.yes > 0 ? `${leadStay.yes} yes` : ""}
                        <span aria-hidden>›</span>
                      </span>
                    </button>
                  </li>
                </ul>
              </GlassCard>

              {(pendingVoters.length > 0 || debts.length > 0) && (
                <GlassCard className="p-5" surface="frosted">
                  <h3 className="font-display font-bold">Pending</h3>
                  <ul className="mt-3 space-y-2">
                    {pendingVoters.length > 0 && (
                      <li>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between rounded-xl bg-[var(--card)]/70 px-3 py-2 text-left text-sm"
                          onClick={() => goTab("discover")}
                        >
                          <span className="font-semibold">
                            {pendingVoters.length} traveler
                            {pendingVoters.length === 1 ? "" : "s"} still need to vote
                          </span>
                          <span className="text-[var(--muted-foreground)]">›</span>
                        </button>
                      </li>
                    )}
                    {debts.length > 0 && (
                      <li>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between rounded-xl bg-[var(--card)]/70 px-3 py-2 text-left text-sm"
                          onClick={() => goTab("tab")}
                        >
                          <span className="font-semibold">
                            {debts.length} unsettled balance
                            {debts.length === 1 ? "" : "s"} on Tab
                          </span>
                          <span className="text-[var(--muted-foreground)]">›</span>
                        </button>
                      </li>
                    )}
                  </ul>
                </GlassCard>
              )}
            </aside>
          </div>
        )}

        {tab === "tab" && (
          <div className="grid gap-4 lg:grid-cols-[minmax(300px,0.9fr)_minmax(0,1.4fr)] lg:items-start lg:gap-8">
            <GlassCard className="p-5 lg:sticky lg:top-6" surface="frosted">
              <h3 className="font-display font-bold">Balances</h3>
              <ul className="mt-3 space-y-2">
                {members.map((m) => {
                  const bal = balances[m.id] || 0;
                  return (
                    <li key={m.id} className="flex justify-between text-sm">
                      <span className="font-semibold">{m.displayName}</span>
                      <span
                        className={
                          bal > 0
                            ? "text-[var(--travis-green)]"
                            : bal < 0
                              ? "text-red-600"
                              : "text-[var(--muted-foreground)]"
                        }
                      >
                        {formatMoney(bal, trip.currency)}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {debts.length > 0 && (
                <>
                  <h4 className="mt-4 text-xs font-bold uppercase tracking-wide text-[var(--muted-foreground)]">
                    Who owes whom
                  </h4>
                  <ul className="mt-2 space-y-1 text-sm">
                    {debts.map((d, i) => (
                      <li key={i}>
                        {memberName(d.from)} owes {memberName(d.to)}{" "}
                        <strong>{formatMoney(d.amountMinor, trip.currency)}</strong>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </GlassCard>

            <div className="space-y-4">
              <GlassCard className="space-y-3 p-5" surface="frosted">
                <h3 className="font-display font-bold">Add expense</h3>
                <div className="ios-group">
                  <label className="ios-row">
                    <span className="ios-label">What</span>
                    <input
                      className="ios-control min-w-0 flex-1"
                      placeholder="Required"
                      value={expDesc}
                      onChange={(e) => setExpDesc(e.target.value)}
                    />
                  </label>
                  <label className="ios-row">
                    <span className="ios-label">Amount</span>
                    <input
                      className="ios-control ios-control-amount min-w-0 flex-1"
                      placeholder="0.00"
                      inputMode="decimal"
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                    />
                  </label>
                </div>
                <GlassButton
                  className="w-full font-bold"
                  disabled={!me || !expDesc.trim() || !Number(expAmount)}
                  onClick={() => {
                    if (!me) return;
                    api.addExpense(id, {
                      description: expDesc.trim(),
                      category: "general",
                      amount: Number(expAmount),
                      currency: trip.currency,
                      payerId: me.id,
                      splitMemberIds: members.map((m) => m.id),
                      createdBy: me.id,
                    });
                    setExpDesc("");
                    setExpAmount("");
                  }}
                >
                  Split equally
                </GlassButton>
              </GlassCard>

              <div className="space-y-2">
                {expenses.map((e) => (
                  <GlassCard key={e.id} className="p-4" surface="frosted">
                    <div className="flex justify-between gap-2">
                      <div>
                        <p className="font-semibold">{e.description}</p>
                        <p className="text-xs text-[var(--muted-foreground)]">
                          Paid by {memberName(e.payers[0]?.memberId)} · {e.expenseDate}
                        </p>
                      </div>
                      <p className="font-bold">
                        {formatMoney(e.tripAmountMinor, trip.currency)}
                      </p>
                    </div>
                  </GlassCard>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "crew" && (
          <div className="ios-group">
            {members.map((m) => (
              <div key={m.id} className="ios-row gap-3">
                <div
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold text-white"
                  style={{ background: m.color }}
                >
                  {m.displayName.slice(0, 1)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {m.displayName}
                    {m.isLeader ? " · Captain" : ""}
                  </p>
                  <p className="truncate text-sm text-[var(--muted-foreground)]">
                    {[m.role || m.slotLabel, m.loreDescription].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className="shrink-0 text-[12px] text-[var(--muted-foreground)]">
                  {m.joinedAt ? "Joined" : "Invited"}
                </span>
              </div>
            ))}
          </div>
        )}
      </main>
      </div>

      <nav className="bottom-nav">
        <div className="bottom-nav-inner">
          {(
            [
              ["discover", "Explore"],
              ["plan", "Plan"],
              ["tab", "Tab"],
              ["crew", "Members"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className="bnav-btn"
              data-active={tab === k}
              onClick={() => goTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>

      {me && (
        <TravisFab
          expression={assistantOpen ? "thinking" : "idle"}
          onClick={openAssistant}
        />
      )}

      {me && (
        <div
          ref={assistantShellRef}
          className={`travis-assistant-overlay fixed inset-0 z-50 flex h-dvh flex-col bg-black/30 p-0 sm:items-center sm:justify-center sm:p-3 ${
            assistantOpen ? "" : "hidden"
          }`}
          style={{ overscrollBehavior: "none", touchAction: "none" }}
          data-scroll-lock={assistantOpen ? "open" : undefined}
          role="dialog"
          aria-modal="true"
          aria-hidden={!assistantOpen}
          aria-label="Travis assistant"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAssistantOpen(false);
          }}
        >
          <GlassCard
            className="travis-assistant-panel flex h-full max-h-none w-full flex-col rounded-none p-0 sm:h-auto sm:max-h-[80dvh] sm:max-w-md sm:rounded-2xl"
            surface="frosted"
          >
            <div
              className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-4 py-3"
              style={{ touchAction: "none" }}
            >
              <div className="flex items-center gap-2">
                <Travis size={36} expression="idle" />
                <div>
                  <p className="font-display font-bold">Travis</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-[var(--foreground)] transition hover:bg-[var(--surface)] active:scale-95 touch-manipulation"
                onClick={() => setAssistantOpen(false)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>
            <div
              ref={chatScrollRef}
              data-assistant-scroll
              data-scroll-lock-scroll
              className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3"
              style={{ WebkitOverflowScrolling: "touch" }}
            >
              {messages.length === 0 && (
                <div className="space-y-3">
                  <p className="text-sm text-[var(--muted-foreground)]">
                    Add a hard no, must-do, or paste a guide URL.
                  </p>
                  <button
                    type="button"
                    className="rounded-full border border-[color-mix(in_srgb,var(--travis-green)_40%,var(--border))] bg-[color-mix(in_srgb,var(--travis-green)_10%,var(--card))] px-3 py-1.5 text-xs font-bold text-[var(--deep-forest)]"
                    onClick={() =>
                      setChatInput(
                        "add these to the list https://www.instagram.com/madridfoodies/",
                      )
                    }
                  >
                    Add spots from a guide URL
                  </button>
                </div>
              )}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-2xl px-3 py-2 text-sm ${
                    m.role === "user"
                      ? "ml-auto max-w-[90%] bg-[var(--travis-green)] text-[#071A12]"
                      : m.previews?.length
                        ? "w-full max-w-full bg-[var(--card)]/90 text-[var(--deep-forest)]"
                        : "max-w-[90%] bg-[var(--card)]/90 text-[var(--deep-forest)]"
                  }`}
                >
                  <p className={m.previews?.length ? "mb-2 font-semibold" : undefined}>
                    {m.content}
                  </p>
                  {m.previews && m.previews.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      {m.previews.map((p) => (
                        <button
                          key={p.optionId}
                          type="button"
                          className="flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--muted)]/40 px-2.5 py-2 text-left"
                          onClick={() => {
                            setAssistantOpen(false);
                            goTab("discover");
                            if (p.kind === "flight" || p.kind === "stay") {
                              setFilter(p.kind);
                            } else if (p.kind === "restaurant") {
                              setFilter("activity");
                              setActSub("food");
                            } else if (p.kind === "activity") {
                              setFilter("activity");
                              setActSub("do");
                            } else {
                              setFilter("all");
                            }
                            setHighlightOptionId(p.optionId);
                            window.setTimeout(() => {
                              document
                                .getElementById(`opt-${p.optionId}`)
                                ?.scrollIntoView({ block: "center", behavior: "smooth" });
                            }, 80);
                            window.setTimeout(() => setHighlightOptionId(null), 2000);
                          }}
                        >
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt=""
                              width={40}
                              height={40}
                              className="h-10 w-10 shrink-0 rounded-lg object-cover"
                            />
                          ) : null}
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-[13px] font-bold">{p.title}</span>
                              {p.tag ? (
                                <span className="shrink-0 text-[10.5px] font-extrabold text-[var(--travis-green)]">
                                  {p.tag}
                                </span>
                              ) : null}
                            </span>
                            {p.subtitle ? (
                              <span className="mt-0.5 block truncate text-[12px] text-[var(--muted-foreground)]">
                                {p.subtitle}
                              </span>
                            ) : null}
                          </span>
                          {p.priceAmount != null && p.priceAmount > 0 ? (
                            <span className="shrink-0 text-[13px] font-extrabold tabular-nums">
                              {formatMoney(
                                Math.round(p.priceAmount * 100),
                                p.priceCurrency || trip.currency,
                              )}
                            </span>
                          ) : null}
                          <span className="shrink-0 text-[var(--muted-foreground)]" aria-hidden>
                            →
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <form
              className="flex shrink-0 gap-2 border-t border-[var(--border)] p-3"
              style={{ touchAction: "none" }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatInput.trim()) return;
                chatStickToBottomRef.current = true;
                api.sendAssistantMessage(id, me.id, chatInput.trim());
                setChatInput("");
                scrollChatToBottom(true);
                focusChatInput();
              }}
            >
              <input
                ref={chatInputRef}
                className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--card)]/90 px-3 py-2 text-base outline-none focus:ring-2 focus:ring-[var(--travis-green)]"
                placeholder="Ask Travis anything"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                enterKeyHint="send"
                aria-label="Message Travis"
              />
              <GlassButton
                type="submit"
                size="sm"
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
              >
                Send
              </GlassButton>
            </form>
          </GlassCard>
        </div>
      )}
      <BookingCheckoutSheet />
    </div>
  );
}
