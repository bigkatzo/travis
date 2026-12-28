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

  const metaBits = [clip(poster.destination, 40), poster.dateLine].filter(Boolean);
  const metaLine = metaBits.join(" · ");
  const goingLabel =
    poster.going != null
      ? `${poster.going} ${poster.going === 1 ? "traveler" : "travelers"}`
      : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          overflow: "hidden",
          fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
          background: "#F6F5EF",
        }}
      >
        {/* Warm canvas field */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            background:
              "linear-gradient(145deg, #F6F5EF 0%, #E8F5EE 48%, #F6F5EF 100%)",
          }}
        />

        {/* Deep forest left rail */}
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: 18,
            display: "flex",
            background: "#073B30",
          }}
        />

        {/* Cover plane */}
        <div
          style={{
            position: "absolute",
            top: 36,
            right: 36,
            bottom: 36,
            left: 54,
            display: "flex",
            borderRadius: 28,
            overflow: "hidden",
            boxShadow: "0 24px 60px rgba(7, 59, 48, 0.18)",
            border: "2px solid rgba(7, 59, 48, 0.12)",
          }}
        >
          <img
            src={coverSrc}
            alt=""
            width={1110}
            height={558}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />

          {/* Soft warm scrim for copy legibility */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              background:
                "linear-gradient(180deg, rgba(7,59,48,0.28) 0%, rgba(7,59,48,0.08) 36%, rgba(7,59,48,0.55) 68%, rgba(7,59,48,0.92) 100%)",
            }}
          />
        </div>

        {/* Top brand row */}
        <div
          style={{
            position: "absolute",
            top: 58,
            left: 82,
            right: 64,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg width="52" height="52" viewBox="0 0 128 128" fill="none">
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
                padding: "10px 18px",
                borderRadius: 999,
                background: "#19C76B",
                color: "#073B30",
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: 0.2,
              }}
            >
              Travis
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "12px 20px",
              borderRadius: 999,
              background: "rgba(246,245,239,0.92)",
              border: "1px solid rgba(7,59,48,0.14)",
              color: "#073B30",
              fontSize: 18,
              fontWeight: 800,
              letterSpacing: 1.4,
            }}
          >
            JOIN TRIP
          </div>
        </div>

        {/* Bottom copy */}
        <div
          style={{
            position: "absolute",
            left: 82,
            right: 64,
            bottom: 62,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: poster.known ? 52 : 46,
              fontWeight: 800,
              letterSpacing: -1.1,
              color: "#F6F5EF",
              lineHeight: 1.08,
              maxWidth: 980,
            }}
          >
            {clip(poster.title, 48)}
          </div>

          {metaLine ? (
            <div
              style={{
                display: "flex",
                marginTop: 12,
                fontSize: 26,
                fontWeight: 600,
                color: "rgba(246,245,239,0.92)",
                lineHeight: 1.2,
              }}
            >
              {metaLine}
            </div>
          ) : null}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: goingLabel || metaLine ? 20 : 16,
              gap: 24,
            }}
          >
            {goingLabel ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "10px 18px",
                  borderRadius: 999,
                  background: "rgba(25,199,107,0.28)",
                  border: "1px solid rgba(25,199,107,0.7)",
                  color: "#E8FFF2",
                  fontSize: 22,
                  fontWeight: 700,
                }}
              >
                {goingLabel}
              </div>
            ) : (
              <div style={{ display: "flex" }} />
            )}

            <div
              style={{
                display: "flex",
                fontSize: 22,
                fontWeight: 600,
                color: "rgba(246,245,239,0.78)",
                letterSpacing: 0.2,
              }}
            >
              {poster.hostPath}
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
