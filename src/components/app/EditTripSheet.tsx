"use client";

import { useEffect, useId, useState, type CSSProperties, type FormEvent } from "react";
import {
  computeTravelerMix,
  rosterSeatLabel,
  type GuestRosterEntry,
  type TravelerType,
} from "@/lib/ai/traveler-mix";
import { createCrewAddition, crewMixCounts } from "@/lib/trips/crew";
import { TRAVEL_CURRENCIES, CURRENCY_META } from "@/lib/fx-currencies";
import { cleanOrigins, placeKey, tripOrigins } from "@/lib/trips/edit-trip-origins";
import styles from "./EditTripSheet.module.css";
import { CrewPhotoChips } from "./CrewPhotoChips";

type PriceRow = {
  depart?: string;
  return?: string;
  tripTotal?: number | null;
  flightTotal?: number | null;
  stayTotal?: number | null;
};

type DateInfo = {
  locked: boolean;
  currency: string;
  prices: PriceRow[];
  window: { start: string; end: string } | null;
  events: Array<{ date: string; title: string }>;
};

type TripEditSeed = {
  slug: string;
  title: string;
  destination: string;
  origins: string[];
  startDate: string;
  endDate: string;
  travelers: number;
  currency: string;
  notes: string;
  guestRoster: GuestRosterEntry[];
  dateInfo: DateInfo;
};

type Props = {
  tripId: string;
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
};

const ROOMING: Array<{ id: TravelerType; label: string }> = [
  { id: "solo", label: "Solo" },
  { id: "shared", label: "Shared" },
  { id: "couple", label: "Couple" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function rosterMix(roster: GuestRosterEntry[]) {
  return computeTravelerMix(crewMixCounts(roster));
}

function localToday() {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

function nights(start: string, end: string) {
  return Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000);
}

function shortDate(iso: string) {
  return MONTHS[Number(iso.slice(5, 7)) - 1] + " " + Number(iso.slice(8, 10));
}

export function editTripDateLabel(start: string, end: string): string {
  if (!start || !end) return "Choose dates";
  start = start.slice(0, 10);
  end = end.slice(0, 10);
  const count = nights(start, end);
  let range: string;
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    range = shortDate(start) + ", " + start.slice(0, 4) + " – " + shortDate(end) + ", " + end.slice(0, 4);
  } else if (start.slice(0, 7) === end.slice(0, 7)) {
    range = shortDate(start) + " – " + Number(end.slice(8, 10));
  } else {
    range = shortDate(start) + " – " + shortDate(end);
  }
  return range + " · " + count + (count === 1 ? " night" : " nights");
}

function Icon({ name, size = 16 }: { name: "plus" | "x" | "calendar" | "down"; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === "plus" ? <path d="M12 5v14M5 12h14" /> : null}
      {name === "x" ? <path d="M18 6 6 18M6 6l12 12" /> : null}
      {name === "down" ? <path d="m6 9 6 6 6-6" /> : null}
      {name === "calendar" ? (
        <>
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </>
      ) : null}
    </svg>
  );
}

/**
 * Minimalist Captain control: tweak dates / origin / guests and re-run live search.
 */
export function EditTripSheet(props: Props) {
  if (!props.open) return null;
  return <EditTripForm key={props.tripId} {...props} />;
}

function EditTripForm({ tripId, open, onClose, onSaved }: Props) {
  const id = useId();
  const [seed, setSeed] = useState<TripEditSeed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [originDraft, setOriginDraft] = useState("");
  const [crewName, setCrewName] = useState("");
  const [crewType, setCrewType] = useState<TravelerType>("shared");
  const [partner, setPartner] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [pendingStart, setPendingStart] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !tripId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/trips/" + encodeURIComponent(tripId), {
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          trip?: {
            slug?: string;
            title?: string;
            destination?: string | null;
            startDate?: string | null;
            endDate?: string | null;
            currency?: string;
            metadata?: Record<string, unknown>;
          };
          members?: Array<{ role?: string; partySize?: number }>;
          dateMatrix?: PriceRow[];
          dateView?: {
            locked?: boolean;
            state?: { window?: { start: string; end: string } | null };
            events?: Array<{ date: string; title: string }>;
          };
        } | null;
        if (cancelled) return;
        if (!res.ok || !json?.ok || !json.trip) {
          setError("Could not load trip.");
          return;
        }
        const meta = json.trip.metadata || {};
        const plan = meta.plan as
          | { currency?: string; party?: { travelers?: number } }
          | undefined;
        const captain = json.members?.find((m) => m.role === "captain");
        const travelers =
          (typeof meta.travelerCount === "number" && meta.travelerCount) ||
          plan?.party?.travelers ||
          captain?.partySize ||
          2;
        const roster = Array.isArray(meta.guestRoster)
          ? (meta.guestRoster as GuestRosterEntry[])
          : [];
        const prices = Array.isArray(json.dateMatrix)
          ? json.dateMatrix
          : Array.isArray(meta.dateMatrix) ? (meta.dateMatrix as PriceRow[]) : [];
        setSeed({
          slug: json.trip.slug || tripId,
          title: json.trip.title || "",
          destination: json.trip.destination || "",
          origins: tripOrigins(meta),
          startDate: json.trip.startDate?.slice(0, 10) || "",
          endDate: json.trip.endDate?.slice(0, 10) || "",
          travelers: Number(travelers) || 2,
          currency: json.trip.currency || "USD",
          notes: typeof meta.notes === "string" ? meta.notes : "",
          guestRoster: roster,
          dateInfo: {
            locked: Boolean(json.dateView?.locked),
            currency: plan?.currency || json.trip.currency || "USD",
            prices,
            window: json.dateView?.state?.window || null,
            events: json.dateView?.events || [],
          },
        });
      } catch {
        if (!cancelled) setError("Could not load trip.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, tripId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (calendarOpen) {
        setCalendarOpen(false);
        setPendingStart(null);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, calendarOpen, onClose]);

  if (!open) return null;

  function pendingCrew(): GuestRosterEntry | null {
    const name = crewName.trim();
    if (!name) return null;
    return {
      id: "guest:" + crypto.randomUUID().slice(0, 8),
      name,
      travelerType: crewType,
      ...(crewType === "couple" && partner.trim() ? { partnerName: partner.trim() } : {}),
    };
  }

  function changeRoster(guestRoster: GuestRosterEntry[]) {
    setSeed((current) => current ? {
      ...current,
      guestRoster,
      travelers: rosterMix(guestRoster).travelerCount || current.travelers,
    } : current);
  }

  function addOrigin() {
    if (!seed || !originDraft.trim()) return;
    const next = cleanOrigins([...seed.origins, originDraft.trim()]);
    if (next.length > 8) {
      setError("You can add up to 8 departure cities.");
      return;
    }
    setSeed({ ...seed, origins: next });
    setOriginDraft("");
    setError(null);
  }

  function addCrew() {
    if (!seed) return;
    const guest = pendingCrew();
    if (!guest) return;
    changeRoster(createCrewAddition(seed.guestRoster, guest));
    setCrewName("");
    setPartner("");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!seed || busy) return;
    if (pendingStart) {
      setError("Choose the last day of your trip.");
      return;
    }
    const origins = cleanOrigins([
      ...seed.origins,
      ...(originDraft.trim() ? [originDraft.trim()] : []),
    ]);
    if (!origins.length || origins.length > 8) {
      setError(!origins.length ? "Add at least one departure city." : "You can add up to 8 departure cities.");
      return;
    }
    const guest = pendingCrew();
    const guestRoster = guest ? createCrewAddition(seed.guestRoster, guest) : seed.guestRoster;
    const mix = rosterMix(guestRoster);
    const addedPeople = guest ? rosterMix(guestRoster).travelerCount - rosterMix(seed.guestRoster).travelerCount : 0;
    const travelers = guest
      ? seed.guestRoster.some((g) => g.individual) ? Math.max(seed.travelers, seed.travelers + addedPeople) : mix.travelerCount || seed.travelers
      : seed.travelers;

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/trips/" + encodeURIComponent(seed.slug), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: seed.title,
          destination: seed.destination,
          origins,
          origin: origins[0],
          startDate: seed.startDate || null,
          endDate: seed.endDate || null,
          travelers,
          currency: seed.currency,
          notes: seed.notes || null,
          guestRoster,
          travelerMix: mix,
          replan: true,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Could not update trip.");
        return;
      }
      onSaved?.();
      onClose();
      window.location.reload();
    } catch {
      setError("Could not update trip.");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!seed || deleting) return;
    if (!window.confirm("Archive this trip? Guests will lose access.")) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch("/api/trips/" + encodeURIComponent(seed.slug), {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        setError(json?.error || "Could not delete trip.");
        return;
      }
      window.location.assign("/app");
    } catch {
      setError("Could not delete trip.");
    } finally {
      setDeleting(false);
    }
  }

  const currencies: string[] = [...TRAVEL_CURRENCIES];
  if (seed?.currency && !currencies.includes(seed.currency)) currencies.push(seed.currency);

  return (
    <div className={styles.overlay}>
      <button type="button" className={styles.backdrop} aria-label="Close" onClick={onClose} />
      <form
        onSubmit={onSubmit}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id + "-title"}
      >
        <div className={styles.header}>
          <h2 id={id + "-title"} className={styles.title}>Edit trip</h2>
          <button type="button" onClick={onClose} className={styles.close}>Close</button>
        </div>

        {!seed ? (
          error ? null : <p className={styles.loading}>Loading…</p>
        ) : (
          <div className={styles.fields}>
            <div>
              <label className={styles.label} htmlFor={id + "-destination"}>Destination</label>
              <input
                id={id + "-destination"}
                className={styles.input}
                value={seed.destination}
                onChange={(e) => setSeed({ ...seed, destination: e.target.value })}
              />
            </div>

            <div>
              <label className={styles.label} htmlFor={id + "-origin"}>Departing from</label>
              <div className={styles.originBox}>
                {seed.origins.map((city) => (
                  <span key={placeKey(city)} className={styles.chip}>
                    <span className={styles.chipName} title={city}>{city}</span>
                    <button
                      type="button"
                      className={styles.remove}
                      aria-label={"Remove " + city}
                      onClick={() => setSeed({ ...seed, origins: seed.origins.filter((o) => o !== city) })}
                    >
                      <Icon name="x" size={13} />
                    </button>
                  </span>
                ))}
                <input
                  id={id + "-origin"}
                  className={styles.originInput}
                  placeholder="Add city"
                  autoComplete="off"
                  maxLength={160}
                  value={originDraft}
                  onChange={(e) => setOriginDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addOrigin();
                    }
                  }}
                />
                {originDraft.trim() ? (
                  <button type="button" className={styles.add + " " + styles.smallAdd}
                    aria-label="Add departure city" onClick={addOrigin}>
                    <Icon name="plus" />
                  </button>
                ) : null}
              </div>
            </div>

            <div>
              <span className={styles.label}>Dates</span>
              <button
                type="button"
                className={styles.control + " " + styles.dateButton}
                aria-label={"Dates: " + editTripDateLabel(seed.startDate, seed.endDate)}
                aria-expanded={calendarOpen}
                aria-controls={id + "-calendar"}
                disabled={seed.dateInfo.locked}
                onClick={() => {
                  setCalendarOpen(!calendarOpen);
                  setPendingStart(null);
                }}
              >
                <span className={styles.dateText}>
                  <Icon name="calendar" />
                  {editTripDateLabel(seed.startDate, seed.endDate)}
                </span>
                <span className={styles.chevron + (calendarOpen ? " " + styles.expanded : "")}>
                  {seed.dateInfo.locked ? "Locked" : <Icon name="down" />}
                </span>
              </button>
              {calendarOpen ? (
                <div id={id + "-calendar"}>
                  <RangeCalendar
                    start={seed.startDate}
                    end={seed.endDate}
                    pendingStart={pendingStart}
                    info={seed.dateInfo}
                    travelers={seed.travelers}
                    onPick={(day) => {
                      setError(null);
                      if (!pendingStart || day <= pendingStart) {
                        setPendingStart(day);
                        return;
                      }
                      setSeed({ ...seed, startDate: pendingStart, endDate: day });
                      setPendingStart(null);
                      setCalendarOpen(false);
                    }}
                    onDone={() => {
                      if (pendingStart) {
                        setError("Choose the last day of your trip.");
                        return;
                      }
                      setCalendarOpen(false);
                    }}
                  />
                </div>
              ) : null}
            </div>

            <section aria-labelledby={id + "-crew"}>
              <p id={id + "-crew"} className={styles.label}>Crew</p>
              <CrewPhotoChips slug={seed.slug} />
              {seed.guestRoster.length ? (
                <ul className={styles.chips + " " + styles.crewChips}>
                  {seed.guestRoster.map((guest) => (
                    <li key={guest.id} className={styles.chip}>
                      {guest.individual ? (
                        <input
                          className={styles.chipName}
                          style={{ width: Math.max(3, Math.min(16, (guest.placeholder ? guest.shortLabel || guest.name : guest.name).length + 1)) + "ch", background: "transparent", border: 0, color: "inherit", font: "inherit", padding: 0 }}
                          aria-label={"Edit name for " + guest.name}
                          title={guest.name}
                          maxLength={48}
                          value={guest.placeholder ? guest.shortLabel || guest.name : guest.name}
                          onFocus={(e) => { if (guest.placeholder) e.currentTarget.select(); }}
                          onChange={(e) => {
                            const value = e.target.value;
                            setSeed((current) => current ? {
                              ...current,
                              guestRoster: current.guestRoster.map((g) => g.id === guest.id ? { ...g, name: value, placeholder: false, shortLabel: undefined } : g),
                            } : current);
                          }}
                          onBlur={(e) => {
                            if (e.target.value.trim()) return;
                            const slot = seed.guestRoster.findIndex((g) => g.id === guest.id) + 1;
                            setSeed((current) => current ? {
                              ...current,
                              guestRoster: current.guestRoster.map((g) => g.id === guest.id ? { ...g, name: "Traveler " + slot, placeholder: true, shortLabel: "T" + slot } : g),
                            } : current);
                          }}
                        />
                      ) : (
                        <span className={styles.chipName} title={rosterSeatLabel(guest)}>
                          {rosterSeatLabel(guest)}
                        </span>
                      )}
                      <span className={styles.chipDetail}>· {guest.ageGroup === "child" || guest.ageGroup === "infant"
                        ? guest.ageGroup + (guest.age !== undefined ? " " + guest.age : "") + " · "
                        : ""}{guest.travelerType}</span>
                      {guest.individual && guest.claimStatus === "captain" ? null : <button
                        type="button"
                        className={styles.remove}
                        aria-label={"Remove " + rosterSeatLabel(guest)}
                        onClick={() => changeRoster(seed.guestRoster.filter((g) => g.id !== guest.id))}
                      >
                        <Icon name="x" size={13} />
                      </button>}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className={styles.crewRow}>
                <input
                  className={styles.input + " " + styles.crewName}
                  aria-label="Crew member name"
                  placeholder="Name"
                  autoComplete="off"
                  value={crewName}
                  onChange={(e) => setCrewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addCrew();
                    }
                  }}
                />
                <div className={styles.segmented} role="group" aria-label="Rooming">
                  {ROOMING.map((type) => (
                    <button
                      key={type.id}
                      type="button"
                      className={styles.segment}
                      aria-pressed={crewType === type.id}
                      onClick={() => setCrewType(type.id)}
                    >
                      {type.label}
                    </button>
                  ))}
                </div>
                <button type="button" className={styles.add} aria-label="Add crew member"
                  disabled={!crewName.trim()} onClick={addCrew}>
                  <Icon name="plus" size={18} />
                </button>
              </div>
              {crewType === "couple" ? (
                <input
                  className={styles.input + " " + styles.partner}
                  aria-label="Partner name"
                  placeholder="Partner (optional)"
                  autoComplete="off"
                  value={partner}
                  onChange={(e) => setPartner(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addCrew();
                    }
                  }}
                />
              ) : null}
            </section>

            <div className={styles.pair}>
              <div role="group" aria-labelledby={id + "-guests"}>
                <span id={id + "-guests"} className={styles.label}>Guests</span>
                <div className={styles.control + " " + styles.stepper}>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Fewer guests"
                    disabled={seed.travelers <= 1}
                    onClick={() => setSeed({ ...seed, travelers: Math.max(1, seed.travelers - 1) })}
                  >
                    −
                  </button>
                  <span className={styles.count} aria-live="polite">{seed.travelers}</span>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="More guests"
                    disabled={seed.travelers >= 30}
                    onClick={() => setSeed({ ...seed, travelers: Math.min(30, seed.travelers + 1) })}
                  >
                    +
                  </button>
                </div>
              </div>
              <div>
                <label className={styles.label} htmlFor={id + "-currency"}>Currency</label>
                <div className={styles.selectWrap}>
                  <select
                    id={id + "-currency"}
                    className={styles.control + " " + styles.select}
                    value={seed.currency}
                    onChange={(e) => setSeed({ ...seed, currency: e.target.value })}
                  >
                    {currencies.map((currency) => (
                      <option key={currency} value={currency}
                        title={CURRENCY_META[currency]?.name}>
                        {currency}
                      </option>
                    ))}
                  </select>
                  <span className={styles.selectIcon}><Icon name="down" /></span>
                </div>
              </div>
            </div>
          </div>
        )}

        {error ? <p role="alert" className={styles.error}>{error}</p> : null}

        <div className={styles.footer}>
          <button type="submit" disabled={!seed || busy} className={styles.save}>
            {busy ? "Updating…" : "Save & re-search"}
          </button>
          <button type="button" disabled={!seed || deleting}
            onClick={() => void onDelete()} className={styles.archive}>
            {deleting ? "Archiving…" : "Archive trip"}
          </button>
        </div>
      </form>
    </div>
  );
}

function RangeCalendar({
  start, end, pendingStart, info, travelers, onPick, onDone,
}: {
  start: string;
  end: string;
  pendingStart: string | null;
  info: DateInfo;
  travelers: number;
  onPick: (day: string) => void;
  onDone: () => void;
}) {
  const today = localToday();
  const [month, setMonth] = useState((start || today).slice(0, 7));
  const [hover, setHover] = useState<string | null>(null);
  const [year, m] = month.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year!, m! - 1, 1)).getUTCDay();
  const count = new Date(Date.UTC(year!, m!, 0)).getUTCDate();
  const rangeStart = pendingStart || start;
  const rangeEnd = pendingStart ? (hover && hover > pendingStart ? hover : "") : end;
  const length = start && end ? nights(start, end) : 0;

  const rows = info.prices.filter((r) => r.depart && r.return && nights(r.depart, r.return) === length);
  const basis = (["tripTotal", "flightTotal", "stayTotal"] as const)
    .map((key) => ({ key, count: rows.filter((r) => Number(r[key]) > 0).length }))
    .sort((a, b) => b.count - a.count)[0]!;
  const prices = new Map<string, number>();
  if (basis.count) {
    for (const row of rows) {
      const value = Number(row[basis.key]);
      if (row.depart && value > 0) prices.set(row.depart, value / Math.max(1, travelers));
    }
  }
  const values = [...prices.values()];
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;

  function move(delta: number) {
    setMonth(new Date(Date.UTC(year!, m! - 1 + delta, 1)).toISOString().slice(0, 7));
  }

  return (
    <div className={styles.calendar}>
      <div className={styles.calendarHead}>
        <button type="button" className={styles.iconButton} aria-label="Previous month"
          disabled={month <= today.slice(0, 7)} onClick={() => move(-1)}>‹</button>
        <span aria-live="polite">{FULL_MONTHS[m! - 1]} {year}</span>
        <button type="button" className={styles.iconButton} aria-label="Next month"
          onClick={() => move(1)}>›</button>
      </div>
      <div className={styles.grid} onMouseLeave={() => setHover(null)}>
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <span key={d} className={styles.weekday} aria-hidden="true">{d}</span>
        ))}
        {Array.from({ length: firstDay }, (_, i) => <span key={"blank-" + i} />)}
        {Array.from({ length: count }, (_, i) => {
          const day = month + "-" + String(i + 1).padStart(2, "0");
          const endpoint = day === rangeStart || day === rangeEnd;
          const inRange = Boolean(rangeStart && rangeEnd && day > rangeStart && day < rangeEnd);
          const inWindow = Boolean(info.window && day >= info.window.start && day <= info.window.end);
          const price = prices.get(day);
          const mix = price != null && max > min ? Math.round(((price - min) / (max - min)) * 100) : 0;
          const events = [...new Set(info.events.filter((e) => e.date === day).map((e) => e.title))];
          const label = [
            shortDate(day) + ", " + year,
            ...events,
            price != null
              ? new Intl.NumberFormat("en-US", {
                  style: "currency", currency: info.currency, maximumFractionDigits: 0,
                }).format(price) + " per person"
              : "",
          ].filter(Boolean).join(", ");
          const cls = [
            styles.day,
            inWindow ? styles.inWindow : "",
            price != null ? styles.priced : "",
            inRange ? styles.inRange : "",
            endpoint ? styles.endpoint : "",
          ].filter(Boolean).join(" ");
          return (
            <button
              key={day}
              type="button"
              data-date={day}
              className={cls}
              style={price != null ? {
                "--heat": "color-mix(in srgb, #F59E42 " + mix + "%, #19C76B)",
              } as CSSProperties : undefined}
              disabled={day < today}
              aria-label={label}
              aria-pressed={endpoint || inRange}
              title={label}
              onMouseEnter={() => setHover(day)}
              onClick={() => onPick(day)}
            >
              {i + 1}
              {events.length ? <i className={styles.eventDot} /> : null}
            </button>
          );
        })}
      </div>
      <div className={styles.calendarFoot}>
        <span>
          {pendingStart
            ? shortDate(pendingStart) + " · choose last day"
            : editTripDateLabel(start, end)}
        </span>
        <button type="button" className={styles.done} onClick={onDone}>Done</button>
      </div>
    </div>
  );
}
