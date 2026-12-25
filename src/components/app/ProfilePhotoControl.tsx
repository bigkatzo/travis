"use client";

import { useRef, useState } from "react";
import { pickGeneratedCover } from "@/lib/trip-covers";

type Props = {
  name: string;
  color?: string;
  avatarUrl?: string | null;
  onChange: (url: string | null) => void;
};

/** Unwired Travis AI stub for profile photos. Upload works locally. */
export function ProfilePhotoControl({
  name,
  color = "#19C76B",
  avatarUrl,
  onChange,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [generating, setGenerating] = useState(false);
  const [note, setNote] = useState(false);

  function onUpload(file: File | null) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") onChange(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function onGenerate() {
    if (generating) return;
    setGenerating(true);
    setNote(false);
    window.setTimeout(() => {
      // Local stub: curated photo until Travis AI is live.
      onChange(pickGeneratedCover(`pfp:${name}`));
      setGenerating(false);
      setNote(true);
    }, 700);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div
          className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full text-lg font-bold text-white"
          style={{ background: color }}
        >
          {generating ? (
            <span className="h-full w-full animate-pulse bg-[color-mix(in_srgb,white_25%,transparent)]" />
          ) : avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            name.slice(0, 1).toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[var(--foreground)]">Profile photo</p>
          {note ? (
            <p className="mt-0.5 text-[12px] text-[var(--muted-foreground)]">
              Connects when Travis AI is live
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="inline-flex h-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-[13px] font-semibold transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
          onClick={() => inputRef.current?.click()}
        >
          Upload photo
        </button>
        <button
          type="button"
          className="inline-flex h-10 items-center justify-center rounded-full bg-[#19C76B] px-4 text-[13px] font-bold text-white transition hover:brightness-105 disabled:opacity-55"
          disabled={generating}
          onClick={onGenerate}
        >
          Generate with Travis
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            onUpload(e.target.files?.[0] || null);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
