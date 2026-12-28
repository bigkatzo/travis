import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { fetchTravisAsset } from "@/lib/media/storage";
import { resolveInvitePoster } from "@/lib/media/trip-poster";
import { coverForDestination, GENERATED_COVER_PRESETS } from "@/lib/trip-covers";

export const alt = "Travis trip invite";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const HULL =
  "M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z";
const RING_L =
  "M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z";
const RING_R =
  "M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z";
const EYE_L =
  "M50 47 A6 6 0 0 1 56 53 V65 A6 6 0 0 1 44 65 V53 A6 6 0 0 1 50 47 Z";
const EYE_R =
  "M78 47 A6 6 0 0 1 84 53 V65 A6 6 0 0 1 72 65 V53 A6 6 0 0 1 78 47 Z";

async function loadCoverSrc(coverPath: string, destination: string): Promise<string> {
  if (!GENERATED_COVER_PRESETS.includes(coverPath)) {
    const asset = await fetchTravisAsset(coverPath);
    if (asset) return `data:${asset.contentType};base64,${asset.bytes.toString("base64")}`;
  }
  const local = GENERATED_COVER_PRESETS.includes(coverPath)
    ? coverPath
    : coverForDestination(destination);
  const buf = await readFile(join(process.cwd(), "public", local.slice(1)));
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

type Props = { params: Promise<{ code: string }> };

/**
 * WhatsApp / iMessage / X link preview (1200x630).
 * Warm Travis canvas framing, deep-forest accents, green pill badge,
 * and the trip's cached cover (AI CDN or curated public asset).
 */
export default async function TripInviteOpenGraphImage({ params }: Props) {
  const { code: rawCode } = await params;
  const poster = await resolveInvitePoster(rawCode);
  if (!poster) return new Response("Not found", { status: 404 });
  const coverSrc = await loadCoverSrc(poster.coverPath, poster.destination);

  const goingLabel =
    poster.going != null
      ? `${poster.going} ${poster.going === 1 ? "traveler" : "travelers"}`
      : null;
  const title = clip(poster.title, 48);
  const details = [clip(poster.destination, 36), poster.dateLine, goingLabel].filter(
    (line): line is string => Boolean(line),
  );

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          padding: 28,
          background: "#F6F5EF",
          fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
        }}
      >
        <div
          style={{
            width: 470,
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "16px 36px 16px 16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <svg width="56" height="56" viewBox="0 0 128 128" fill="none">
              <g transform="rotate(-9 64 64)">
                <path d={HULL} fill="#19C76B" fillRule="evenodd" />
                <path d={RING_L} fill="#19C76B" fillRule="evenodd" />
                <path d={RING_R} fill="#19C76B" fillRule="evenodd" />
                <path d={EYE_L} fill="#073B30" fillRule="evenodd" />
                <path d={EYE_R} fill="#073B30" fillRule="evenodd" />
              </g>
            </svg>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "8px 20px",
                borderRadius: 999,
                background: "#19C76B",
                color: "#073B30",
                fontSize: 24,
                fontWeight: 800,
              }}
            >
              Travis
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                fontSize: title.length > 24 ? 46 : 58,
                fontWeight: 800,
                letterSpacing: -1.2,
                color: "#073B30",
                lineHeight: 1.1,
                wordBreak: "break-word",
              }}
            >
              {title}
            </div>
            <div style={{ display: "flex", flexDirection: "column", marginTop: 22, gap: 6 }}>
              {details.map((line) => (
                <div
                  key={line}
                  style={{ display: "flex", fontSize: 26, color: "rgba(7,59,48,0.78)" }}
                >
                  {line}
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div
              style={{
                display: "flex",
                alignSelf: "flex-start",
                padding: "12px 24px",
                borderRadius: 999,
                background: "#073B30",
                color: "#F6F5EF",
                fontSize: 22,
                fontWeight: 700,
              }}
            >
              Join the trip
            </div>
            <div style={{ display: "flex", fontSize: 20, color: "rgba(7,59,48,0.6)" }}>
              {poster.hostPath}
            </div>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            height: "100%",
            display: "flex",
            borderRadius: 28,
            overflow: "hidden",
            background: "#073B30",
          }}
        >
          <img
            src={coverSrc}
            alt=""
            width={674}
            height={574}
            style={{ width: 674, height: 574, objectFit: "cover", borderRadius: 28 }}
          />
        </div>
      </div>
    ),
    { ...size },
  );
}
