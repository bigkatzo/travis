"use client";

import type { TripBrief } from "@/lib/ai/trip-profile";

type Props = {
  brief: TripBrief;
  onApprove: () => void;
  onKeepTweaking: () => void;
  approving?: boolean;
  /** Captain name collected on the card (no separate name step). */
  captainName?: string;
  onCaptainNameChange?: (name: string) => void;
  /** Show the name field when we do not already have a usable name. */
  showNameField?: boolean;
  /** Hide Approve / Keep tweaking when the chat confirm already approved. */
  hideActions?: boolean;
};

function Row({ label, value }: { label: string; value: string }) {
  if (!value.trim()) return null;
  return (
    <div className="ios-row">
      <span className="ios-label">{label}</span>
      <span className="ios-value min-w-0 break-words leading-snug">{value}</span>
    </div>
  );
}

function briefGroupLabel(group?: TripBrief["profile"]["groupProfile"]): string {
  if (!group) return "";
  const k = group.keyPeople?.[0];
  if (k) {
    const role = k.role.trim();
    const person = k.person.trim();
    const same = (a: string, c: string) => a.toLowerCase() === c.toLowerCase();
    const label = !person || same(person, role) || /^(my|our)\s/i.test(person) && person.toLowerCase().includes(role.toLowerCase())
      ? role
      : `${person}, ${role}`;
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const r = group.relationship?.trim() || "";
  return r ? r.charAt(0).toUpperCase() + r.slice(1) : "";
}

/**
 * Minimal Trip Brief Approval Card shown inside /app/create chat
 * when intake-chat returns readyForApproval.
 */
export function TripBriefApprovalCard({
  brief,
  onApprove,
  onKeepTweaking,
  approving,
  captainName = "",
  onCaptainNameChange,
  showNameField = false,
  hideActions = false,
}: Props) {
  const skipped = brief.profile?.skippedCategories || [];
  const noStays = skipped.includes("stays");
  const noActivities = skipped.includes("activities");
  const noFlights = skipped.includes("flights");
  const NR = "Not relevant";
  const activities = noActivities
    ? NR
    : brief.activities.length > 0 ? brief.activities.join(", ") : "";

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)]">
        <div className="border-b border-[var(--border)] px-4 py-3 sm:px-5">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-foreground)]">
            Trip brief
          </p>
          <h2 className="mt-1 font-display text-xl font-bold tracking-tight">
            {brief.title}
          </h2>
        </div>
        <div>
          <Row label="Route" value={noFlights ? `${brief.destination} · flights not relevant` : brief.route} />
          {(brief.profile?.cityStops?.length || 0) >= 2 ? (
            <Row
              label="Cities"
              value={[
                brief.profile.cityStops!.map((s) => `${s.city} ${s.nights ? `${s.nights} night${s.nights === 1 ? "" : "s"}` : "TBD"}`).join(" · "),
                !noFlights && brief.profile.flightLegs?.length ? `${brief.profile.flightLegs.length} flights` : "",
              ].filter(Boolean).join(" · ")}
            />
          ) : null}
          <Row
            label="Dates"
            value={[brief.datesLabel, brief.flexibilityLabel]
              .filter((v) => v && v !== "Flexibility TBD")
              .join(" · ")}
          />
          <Row
            label="Travelers"
            value={[brief.travelersLabel, briefGroupLabel(brief.profile?.groupProfile)]
              .filter((v, i, arr): v is string =>
                Boolean(v && v.trim()) &&
                (i === 0 || !String(arr[0] || "").toLowerCase().includes(String(v).toLowerCase())))
              .map((v, i) => (i === 1 && v.length > 40 ? "" : v))
              .filter(Boolean)
              .join(" · ")}
          />
          <Row label="Rooms" value={noStays ? NR : brief.roomsLabel} />
          <Row label="Vibe" value={noActivities && brief.vibePurpose === "Vibe TBD" ? NR : brief.vibePurpose} />
          <Row label="Stay" value={noStays ? NR : brief.stayStyle} />
          <Row label="Budget" value={brief.budgetCurrency} />
          {activities ? (
            <Row label="Activities" value={activities} />
          ) : null}
        </div>
      </div>

      {showNameField ? (
        <label className="block space-y-1.5">
          <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-foreground)]">
            Captain name
          </span>
          <input
            className="h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4 text-[15px] outline-none ring-[var(--foreground)] focus:ring-2"
            value={captainName}
            onChange={(e) => onCaptainNameChange?.(e.target.value)}
            placeholder="Your first name"
            autoComplete="given-name"
          />
        </label>
      ) : null}

      {hideActions ? null : (
      <div className="flex flex-col gap-2.5">
        <button
          type="button"
          disabled={approving}
          onClick={onApprove}
          className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] travis-disabled-control"
        >
          {approving ? "Searching…" : "Approve & Search"}
        </button>
        <button
          type="button"
          disabled={approving}
          onClick={onKeepTweaking}
          className="flex h-11 w-full items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)] text-[14px] font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))] travis-disabled-control"
        >
          Keep tweaking
        </button>
      </div>
      )}
    </div>
  );
}
