"use client";

import { useMemo, useState } from "react";
import { AreaGuideMap } from "./AreaGuideMap";
import type { AreaGuideWithPhotos } from "@/lib/ai/area-guide";
import { properCityName } from "@/lib/ai/multi-city";

type Props = {
  guide: AreaGuideWithPhotos;
  onSelectArea: (areaName: string) => void;
  onTakeTheLead: () => void;
  disabled?: boolean;
};

const GRADIENTS = [
  "linear-gradient(145deg, #0B3D32 0%, #1F6B55 45%, #F6F5EF 120%)",
  "linear-gradient(145deg, #073B30 0%, #2A7A62 50%, #D7EADF 120%)",
  "linear-gradient(160deg, #0F2F28 0%, #3E8F74 55%, #F6F5EF 130%)",
  "linear-gradient(150deg, #12483C 0%, #5AA88A 60%, #EEF7F1 125%)",
] as const;

function AreaPhoto({
  name,
  photoUrl,
  index,
}: {
  name: string;
  photoUrl: string | null;
  index: number;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(photoUrl) && !failed;

  return (
    <div
      className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl"
      style={{
        background: GRADIENTS[index % GRADIENTS.length],
      }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl!}
          alt={name}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(246,245,239,0.35),transparent_55%)]" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-[#073B30]/75 via-[#073B30]/15 to-transparent" />
    </div>
  );
}

/**
 * Visual-first neighborhood orientation card for intake chat.
 * Map on top, swipeable/grid photo cards, plus You take the lead CTA.
 */
export function AreaGuideCard({
  guide,
  onSelectArea,
  onTakeTheLead,
  disabled = false,
}: Props) {

  const [mapFailed, setMapFailed] = useState(false);
  const pins = useMemo(() => guide.areas.slice(0, 4), [guide.areas]);

  return (
    <div className="flex max-h-[min(70dvh,560px)] w-full flex-col overflow-y-auto overscroll-contain rounded-[22px] border border-[color-mix(in_srgb,#073B30_12%,transparent)] bg-[#F6F5EF] text-[#073B30] shadow-[var(--shadow-soft)] dark:border-[color-mix(in_srgb,#F6F5EF_12%,transparent)] dark:bg-[#171921] dark:text-[#F6F5EF]">
      <div style={{ position: "relative", width: "100%", aspectRatio: "2 / 1", flexShrink: 0, overflow: "hidden" }} className="relative aspect-[2/1] w-full shrink-0 overflow-hidden bg-[color-mix(in_srgb,#073B30_8%,#F6F5EF)] dark:bg-[color-mix(in_srgb,#F6F5EF_8%,#171921)]">
        <AreaGuideMap
          areas={guide.areas}
          city={guide.city}
          onSelectArea={onSelectArea}
          disabled={disabled}
          fallback={
            guide.mapImageUrl && !mapFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={guide.mapImageUrl}
                alt={guide.city + " neighborhoods"}
                className="h-full w-full object-cover"
                loading="lazy"
                onError={() => setMapFailed(true)}
              />
            ) : (
          <div className="relative flex h-full w-full items-center justify-center">
            <div
              aria-hidden
              className="absolute inset-0 opacity-80"
              style={{
                background:
                  "radial-gradient(circle at 30% 40%, rgba(25,199,107,0.22), transparent 42%), radial-gradient(circle at 70% 55%, rgba(7,59,48,0.18), transparent 46%), linear-gradient(180deg, #E8F2EE, #F6F5EF)",
              }}
            />
            <div className="relative grid w-[86%] grid-cols-2 gap-2 sm:grid-cols-4">
              {pins.map((area, i) => (
                <div
                  key={area.name}
                  className="rounded-xl border border-[#073B30]/12 bg-white/80 px-2 py-2 text-center backdrop-blur dark:border-white/10 dark:bg-black/30"
                >
                  <p className="text-[11px] font-bold tracking-wide text-[#073B30] dark:text-[#F6F5EF]">
                    {i + 1}. {area.name}
                  </p>
                  <p className="mt-0.5 text-[10px] font-medium text-[#073B30]/65 dark:text-[#F6F5EF]/65">
                    {area.lat.toFixed(2)}, {area.lng.toFixed(2)}
                  </p>
                </div>
              ))}
            </div>
          </div>
            )
          }
        />

      </div>

      <div className="space-y-3 px-3 pb-3 pt-3 sm:px-4">
        <div>
          <p className="font-display text-[17px] font-bold tracking-tight text-[#073B30] dark:text-[#F6F5EF]">
            {properCityName(guide.city)}
          </p>
          <p className="mt-1 text-[13px] font-medium leading-snug text-[#073B30]/72 dark:text-[#F6F5EF]/72">
            {guide.overview}
          </p>
        </div>

        <div className="flex gap-3 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] sm:grid sm:grid-cols-2 sm:overflow-visible [&::-webkit-scrollbar]:hidden">
          {pins.map((area, index) => (
            <button
              key={area.name}
              type="button"
              disabled={disabled}
              onClick={() => onSelectArea(area.name)}
              className="relative w-[78%] shrink-0 overflow-hidden rounded-[18px] text-left transition hover:brightness-[1.02] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-60 sm:w-full"
            >
              <AreaPhoto
                name={area.name}
                photoUrl={area.photoUrl}
                index={index}
              />
              <div className="absolute inset-x-0 bottom-0 p-3">
                <p className="text-[15px] font-bold leading-tight text-white drop-shadow">
                  {area.name}
                </p>
                <p className="mt-0.5 text-[12px] font-semibold leading-snug text-white/90">
                  {area.vibe}
                </p>
                {area.stayStyle ? (
                  <p className="mt-0.5 text-[11px] font-medium leading-snug text-white/75">
                    {area.stayStyle}
                  </p>
                ) : null}
              </div>
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={onTakeTheLead}
          className="sticky bottom-0 flex h-12 w-full items-center justify-center rounded-full bg-[#073B30] text-[15px] font-bold text-[#F6F5EF] transition hover:brightness-110 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#19C76B] dark:text-[#071A12]"
        >
          You take the lead
        </button>
      </div>
    </div>
  );
}
