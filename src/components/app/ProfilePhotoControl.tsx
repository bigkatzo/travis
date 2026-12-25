"use client";

import { useRef, useState } from "react";
import { pickGeneratedCover } from "@/lib/trip-covers";

type Props = {
  name: string;
  color?: string;
  avatarUrl?: string | null;
  onChange: (url: string | null) => void;
};

/** Profile photo: tap avatar / Upload photo. Create avatar is an unwired stub. */
export function ProfilePhotoControl({
  name,
  color = "#19C76B",
  avatarUrl,
  onChange,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);

  function onUpload(file: File | null) {
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") onChange(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function onCreateAvatar() {
    if (creating) return;
    setCreating(true);
    window.setTimeout(() => {
      // Unwired local stub until Travis AI is live.
      onChange(pickGeneratedCover(`pfp:${name}`));
      setCreating(false);
    }, 600);
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full text-lg font-bold text-white transition hover:brightness-105"
        style={{ background: color }}
        aria-label="Upload profile photo"
        onClick={() => inputRef.current?.click()}
      >
        {creating ? (
          <span className="h-full w-full animate-pulse bg-[color-mix(in_srgb,white_25%,transparent)]" />
        ) : avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          name.slice(0, 1).toUpperCase()
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-[var(--foreground)]">Profile photo</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            className="text-[13px] font-semibold text-[var(--foreground)] underline-offset-2 hover:underline"
            onClick={() => inputRef.current?.click()}
          >
            Upload photo
          </button>
          <button
            type="button"
            className="text-[13px] font-medium text-[var(--muted-foreground)] underline-offset-2 hover:text-[var(--foreground)] hover:underline disabled:opacity-55"
            disabled={creating}
            onClick={onCreateAvatar}
          >
            Create avatar
          </button>
        </div>
      </div>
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
  );
}
