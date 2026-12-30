"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./CrewInviteStep.module.css";

type Traveler = {
  memberId: string;
  name: string;
  placeholder: boolean;
  shortLabel?: string;
  captain: boolean;
  surprise: boolean;
  description: string;
  socials: string;
  phone: string;
  avatarUrl: string | null;
};

type BuildState = "building" | "ready" | "error";

async function toJpeg(file: File, maxSide = 1280): Promise<Blob> {
  let source: CanvasImageSource;
  let w: number;
  let h: number;
  let close: (() => void) | undefined;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => createImageBitmap(file));
    source = bmp;
    w = bmp.width;
    h = bmp.height;
    close = () => bmp.close();
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("decode"));
        el.src = url;
      });
      source = img;
      w = img.naturalWidth;
      h = img.naturalHeight;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("decode");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  close?.();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("decode");
  return blob;
}

function digits(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function personalInviteUrl(origin: string, slug: string, memberId: string): string {
  return origin + "/t/" + encodeURIComponent(slug) + "?for=" + encodeURIComponent(memberId);
}

export function CrewInviteStep(props: {
  slug: string;
  tripTitle?: string;
  buildState?: BuildState;
  buildLabel?: string;
  initialView?: "profiles" | "invites";
  onContinue: () => void;
  continueLabel?: string;
}) {
  const { slug, buildState = "ready", onContinue } = props;
  const [view, setView] = useState<"profiles" | "invites">(props.initialView || "profiles");
  const [travelers, setTravelers] = useState<Traveler[] | null>(null);
  const [title, setTitle] = useState(props.tripTitle || "your trip");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const target = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/trips/" + encodeURIComponent(slug) + "/crew/details", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; travelers?: Traveler[]; title?: string } | null;
      if (!res.ok || !json?.ok) {
        setTravelers([]);
        return;
      }
      if (!dirty.current) setTravelers(json.travelers || []);
      if (json.title) setTitle(json.title);
    } catch {
      setTravelers([]);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  // Profiles are created with the trip; retry briefly if the list is still empty.
  useEffect(() => {
    if (travelers && travelers.length) return;
    const t = window.setTimeout(() => void load(), 1500);
    return () => window.clearTimeout(t);
  }, [travelers, load]);

  function update(memberId: string, patch: Partial<Traveler>) {
    dirty.current = true;
    setTravelers((cur) => (cur ? cur.map((t) => (t.memberId === memberId ? { ...t, ...patch } : t)) : cur));
  }

  async function save(): Promise<boolean> {
    if (!travelers) return true;
    setSaving(true);
    try {
      const res = await fetch("/api/trips/" + encodeURIComponent(slug) + "/crew/details", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          travelers: travelers.map((t) => ({
            memberId: t.memberId,
            name: t.name,
            description: t.description,
            socials: t.socials,
            phone: t.phone,
          })),
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; travelers?: Traveler[] } | null;
      if (!res.ok || !json?.ok) {
        setNote("Couldn't save right now. Try again.");
        return false;
      }
      dirty.current = false;
      if (json.travelers) setTravelers(json.travelers);
      return true;
    } catch {
      setNote("Can't connect right now. Check your connection and try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function upload(file: File | null) {
    const memberId = target.current;
    target.current = null;
    if (!file || !memberId) return;
    setBusyId(memberId);
    setNote(null);
    try {
      let photo: Blob;
      try {
        photo = await toJpeg(file);
      } catch {
        setNote("That photo couldn't be read. Try a JPG or PNG.");
        return;
      }
      const body = new FormData();
      body.append("photo", photo, "photo.jpg");
      const res = await fetch("/api/trips/" + encodeURIComponent(slug) + "/crew/" + encodeURIComponent(memberId) + "/photo", { method: "POST", body });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; avatarUrl?: string; error?: string } | null;
      if (!res.ok || !json?.ok || !json.avatarUrl) {
        setNote(json?.error || "Couldn't create the avatar right now. Try again.");
        return;
      }
      setTravelers((cur) => (cur ? cur.map((t) => (t.memberId === memberId ? { ...t, avatarUrl: json.avatarUrl! } : t)) : cur));
    } catch {
      setNote("Can't connect right now. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1400);
    } catch {
      setNote("Couldn't copy the link.");
    }
  }

  async function share(url: string, text: string) {
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
      }
    }
    await copy(url, "all");
  }

  const friends = (travelers || []).filter((t) => !t.captain);
  const shareLink = origin + "/t/" + encodeURIComponent(slug);
  const inviteText = "Join " + title + " on Travis";

  const status =
    buildState === "building" ? props.buildLabel || "Building your trip" : buildState === "error" ? "Search hit a snag" : "Your trip is ready";

  return (
    <div className={styles.screen} data-crew-step={view}>
      <div className={styles.status} aria-live="polite">
        <span className={styles.dot + (buildState === "building" ? " " + styles.dotPulse : "")} />
        {status}
      </div>

      {view === "profiles" ? (
        <>
          <h1 className={styles.title}>Your crew</h1>
          <ul className={styles.list}>
            {(travelers || []).map((t) => (
              <li key={t.memberId} className={styles.card}>
                <button
                  type="button"
                  className={styles.face + (busyId === t.memberId ? " " + styles.busy : "")}
                  aria-label={(t.avatarUrl ? "Change photo for " : "Add photo for ") + (t.name || t.shortLabel || "traveler")}
                  disabled={busyId !== null}
                  onClick={() => {
                    target.current = t.memberId;
                    inputRef.current?.click();
                  }}
                >
                  {t.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.avatarUrl} alt="" />
                  ) : (
                    <span className={styles.faceLabel}>{t.captain ? (t.name || "You").slice(0, 1).toUpperCase() : t.shortLabel || (t.name || "?").slice(0, 1).toUpperCase()}</span>
                  )}
                  <span className={styles.cam} aria-hidden>
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                      <circle cx="12" cy="13" r="3.2" />
                    </svg>
                  </span>
                </button>
                <div className={styles.fields}>
                  <div className={styles.nameRow}>
                    <input
                      className={styles.name}
                      value={t.name}
                      placeholder={t.captain ? "Captain" : "Name"}
                      maxLength={48}
                      readOnly={t.captain}
                      aria-label={t.captain ? "Captain name" : "Friend name"}
                      onChange={(e) => update(t.memberId, { name: e.target.value })}
                    />
                    {t.captain ? <span className={styles.role}>Captain</span> : null}
                  </div>
                  <input
                    className={styles.input}
                    value={t.description}
                    placeholder="Short description"
                    maxLength={160}
                    aria-label="Short description"
                    onChange={(e) => update(t.memberId, { description: e.target.value })}
                  />
                  {t.captain ? null : (
                    <div className={styles.pair}>
                      <input
                        className={styles.input}
                        value={t.socials}
                        placeholder="Instagram"
                        maxLength={120}
                        autoCapitalize="none"
                        aria-label="Social handle or link"
                        onChange={(e) => update(t.memberId, { socials: e.target.value })}
                      />
                      <input
                        className={styles.input}
                        value={t.phone}
                        placeholder="WhatsApp"
                        inputMode="tel"
                        maxLength={20}
                        aria-label="Phone or WhatsApp"
                        onChange={(e) => update(t.memberId, { phone: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h1 className={styles.title}>Invites</h1>
          <div className={styles.shareRow}>
            <button type="button" className={styles.primary} onClick={() => void share(shareLink, inviteText)}>Share</button>
            <a className={styles.secondary} href={"https://wa.me/?text=" + encodeURIComponent(inviteText + " " + shareLink)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            <button type="button" className={styles.secondary} onClick={() => void copy(shareLink, "all")}>{copied === "all" ? "Copied" : "Copy link"}</button>
          </div>
          <ul className={styles.list}>
            {friends.map((t) => {
              const url = personalInviteUrl(origin, slug, t.memberId);
              const label = t.name || (t.shortLabel ? "Friend " + t.shortLabel.replace(/^T/, "") : "Friend");
              const text = (t.name ? t.name + ", join " : "Join ") + title + " on Travis";
              const wa = t.phone ? "https://wa.me/" + digits(t.phone) + "?text=" + encodeURIComponent(text + " " + url) : "";
              return (
                <li key={t.memberId} className={styles.invite}>
                  <span className={styles.inviteFace}>
                    {t.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={t.avatarUrl} alt="" />
                    ) : (
                      (t.name ? t.name.slice(0, 1) : t.shortLabel || "?").toUpperCase()
                    )}
                  </span>
                  <span className={styles.inviteName}>{label}</span>
                  {wa ? (
                    <a className={styles.invitePrimary} href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                  ) : (
                    <button type="button" className={styles.invitePrimary} onClick={() => void share(url, text)}>Invite</button>
                  )}
                  <button type="button" className={styles.iconBtn} aria-label={"Copy invite link for " + label} onClick={() => void copy(url, t.memberId)}>
                    {copied === t.memberId ? (
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12l5 5 9-10" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {note ? <p role="alert" className={styles.note}>{note}</p> : null}

      <div className={styles.footer}>
        {view === "profiles" ? (
          <>
            <button type="button" className={styles.ghost} onClick={() => void save().then(() => onContinue())} disabled={saving}>Skip</button>
            <button
              type="button"
              className={styles.primary}
              disabled={saving}
              onClick={() => void save().then((ok) => { if (ok) setView("invites"); })}
            >
              Invites
            </button>
          </>
        ) : (
          <>
            <button type="button" className={styles.ghost} onClick={() => setView("profiles")}>Back</button>
            <button type="button" className={styles.primary} onClick={onContinue} disabled={buildState === "building"}>
              {buildState === "building" ? "Building your trip" : props.continueLabel || "See the trip"}
            </button>
          </>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void upload(e.target.files?.[0] || null);
          e.target.value = "";
        }}
      />
    </div>
  );
}
