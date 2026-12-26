import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { resolveTripInvitePoster } from "@/lib/trip-invite-og";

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

async function loadCoverDataUrl(publicPath: string): Promise<string> {
  const rel = publicPath.replace(/^\//, "");
  const buf = await readFile(join(process.cwd(), "public", rel));
  const lower = rel.toLowerCase();
  const mime = lower.endsWith(".png")
    ? "image/png"
    : lower.endsWith(".webp")
      ? "image/webp"
      : "image/jpeg";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

type Props = { params: Promise<{ code: string }> };

/**
 * Movie-poster invite card for WhatsApp / iMessage / X.
 * Full-bleed cover + cinematic scrim. Never the dark-green + yellow mascot placeholder.
 */
export default async function TripInviteOpenGraphImage({ params }: Props) {
  const { code: rawCode } = await params;
  const poster = resolveTripInvitePoster(rawCode);
  const coverSrc = await loadCoverDataUrl(poster.coverPath);

  const metaLine = [poster.destination, poster.dateLine].filter(Boolean).join(" · ");
  const goingLabel = poster.going != null ? `${poster.going} going` : null;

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
          background: "#0B1210",
        }}
      >
        {/* Full-bleed cover */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={coverSrc}
          alt=""
          width={1200}
          height={630}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />

        {/* Cinematic gradient scrim */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            background:
              "linear-gradient(180deg, rgba(7,12,18,0.42) 0%, rgba(7,12,18,0.18) 34%, rgba(7,12,18,0.55) 58%, rgba(7,12,18,0.92) 100%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: "58%",
            display: "flex",
            background:
              "linear-gradient(180deg, transparent 0%, rgba(7,12,18,0.5) 42%, rgba(7,12,18,0.94) 100%)",
          }}
        />

        {/* Top brand row: Voyager + JOIN TRIP */}
        <div
          style={{
            position: "absolute",
            top: 44,
            left: 56,
            right: 56,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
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
                fontSize: 28,
                fontWeight: 800,
                letterSpacing: -0.4,
                color: "#FFFFFF",
                lineHeight: 1,
              }}
            >
              Travis
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "12px 22px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.14)",
              border: "1px solid rgba(255,255,255,0.28)",
              color: "#FFFFFF",
              fontSize: 18,
              fontWeight: 800,
              letterSpacing: 1.6,
            }}
          >
            JOIN TRIP
          </div>
        </div>

        {/* Bottom copy block */}
        <div
          style={{
            position: "absolute",
            left: 56,
            right: 56,
            bottom: 48,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: poster.known ? 54 : 48,
              fontWeight: 800,
              letterSpacing: -1.2,
              color: "#FFFFFF",
              lineHeight: 1.08,
              maxWidth: 1000,
              textShadow: "0 2px 24px rgba(0,0,0,0.35)",
            }}
          >
            {poster.title}
          </div>

          {metaLine ? (
            <div
              style={{
                display: "flex",
                marginTop: 14,
                fontSize: 28,
                fontWeight: 600,
                color: "rgba(255,255,255,0.9)",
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
              marginTop: goingLabel || metaLine ? 22 : 18,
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
                  background: "rgba(25,199,107,0.22)",
                  border: "1px solid rgba(25,199,107,0.55)",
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
                color: "rgba(255,255,255,0.72)",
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
