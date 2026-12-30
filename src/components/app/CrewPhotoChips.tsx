"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./EditTripSheet.module.css";

type Traveler = {
  memberId: string;
  name: string;
  placeholder: boolean;
  captain: boolean;
  avatarUrl: string | null;
};


/** Downscale to JPEG before upload: stays under Vercel's 4.5 MB body limit, and Safari decodes HEIC here. */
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

/** Captain-only traveler chips: tap a face to add a photo and get an illustrated avatar. */
export function CrewPhotoChips({ slug }: { slug: string }) {
  const [travelers, setTravelers] = useState<Traveler[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const target = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/trips/" + encodeURIComponent(slug) + "/crew/photos", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; captain?: boolean; travelers?: Traveler[] } | null;
      if (!res.ok || !json?.ok || !json.captain) {
        setTravelers([]);
        return;
      }
      setTravelers(json.travelers || []);
    } catch {
      setTravelers([]);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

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
      const res = await fetch(
        "/api/trips/" + encodeURIComponent(slug) + "/crew/" + encodeURIComponent(memberId) + "/photo",
        { method: "POST", body },
      );
      const json = (await res.json().catch(() => null)) as { ok?: boolean; avatarUrl?: string; error?: string } | null;
      if (!res.ok || !json?.ok || !json.avatarUrl) {
        setNote(json?.error || "Couldn't create the avatar right now. Try again.");
        return;
      }
      setTravelers((current) =>
        current ? current.map((t) => (t.memberId === memberId ? { ...t, avatarUrl: json.avatarUrl! } : t)) : current,
      );
      // Update avatars inside the trip workspace without reloading.
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Trip workspace"]');
      frame?.contentWindow?.dispatchEvent(
        new CustomEvent("travis:crew-avatar", { detail: { memberId, avatarUrl: json.avatarUrl } }),
      );
    } catch {
      setNote("Can't connect right now. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (!travelers || !travelers.length) return null;

  return (
    <div className={styles.photoBlock}>
      <ul className={styles.photoChips} aria-label="Traveler photos">
        {travelers.map((t) => (
          <li key={t.memberId}>
            <button
              type="button"
              className={styles.photoChip}
              disabled={busyId !== null}
              aria-label={(t.avatarUrl ? "Change photo for " : "Add photo for ") + t.name}
              title={t.avatarUrl ? "Change photo" : "Add photo"}
              onClick={() => {
                target.current = t.memberId;
                inputRef.current?.click();
              }}
            >
              <span className={styles.photoFace + (busyId === t.memberId ? " " + styles.photoBusy : "")}>
                {t.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={t.avatarUrl} alt="" />
                ) : (
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                    <circle cx="12" cy="13" r="3.2" />
                  </svg>
                )}
              </span>
              <span className={styles.photoName}>{t.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {note ? <p role="alert" className={styles.photoNote}>{note}</p> : null}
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
