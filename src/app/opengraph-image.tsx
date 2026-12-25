import { ImageResponse } from "next/og";
import { OG_SUBLINE, SITE_TAGLINE } from "@/lib/seo";

export const alt = "Travis. Travel, made multiplayer.";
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
const HAPPY_L =
  "M41 63 Q41 55 48 52 Q50 51 52 52 Q59 55 59 63 Q57 66 54 63 Q50 55 46 63 Q43 66 41 63 Z";
const HAPPY_R =
  "M69 63 Q69 55 76 52 Q78 51 80 52 Q87 55 87 63 Q85 66 82 63 Q78 55 74 63 Q71 66 69 63 Z";

/**
 * Active OG: light cream card matching main's layout + sizing
 * (`public/brand/social/og-image.svg` / `public/og-image.png`).
 * Flat green alternate: `public/og-image-green.png`.
 * Copy only differs from main (new subline; no em dashes).
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          background: "linear-gradient(135deg, #F6F5EF 0%, #E8F5EE 100%)",
          fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
          overflow: "hidden",
        }}
      >
        {/* Soft blobs — match main SVG radii/positions */}
        <div
          style={{
            position: "absolute",
            right: -30,
            top: -60,
            width: 360,
            height: 360,
            borderRadius: 999,
            background: "rgba(255, 218, 85, 0.35)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: -50,
            bottom: -80,
            width: 280,
            height: 280,
            borderRadius: 999,
            background: "rgba(101, 184, 245, 0.25)",
          }}
        />
        <div
          style={{
            position: "absolute",
            right: 200,
            bottom: -30,
            width: 200,
            height: 200,
            borderRadius: 999,
            background: "rgba(165, 139, 246, 0.3)",
          }}
        />

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            paddingLeft: 80,
            paddingRight: 340,
            width: "100%",
            height: "100%",
          }}
        >
          {/* Lockup: ~main scale(1.031) Voyager + Travis wordmark height */}
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg
              width="132"
              height="132"
              viewBox="0 0 128 128"
              fill="none"
              style={{ marginLeft: 10 }}
            >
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
                fontSize: 78,
                fontWeight: 800,
                letterSpacing: -1.5,
                color: "#073B30",
                lineHeight: 1,
              }}
            >
              Travis
            </div>
          </div>

          {/* Tagline: main font-size 42 / weight 600 */}
          <div
            style={{
              marginTop: 28,
              fontSize: 42,
              fontWeight: 600,
              color: "#073B30",
              lineHeight: 1.15,
            }}
          >
            {SITE_TAGLINE}
          </div>
          {/* Subcopy: main font-size 28 / weight 500; new copy only */}
          <div
            style={{
              marginTop: 18,
              fontSize: 28,
              fontWeight: 500,
              color: "#557066",
              lineHeight: 1.35,
              maxWidth: 720,
            }}
          >
            {OG_SUBLINE}
          </div>
        </div>

        {/* Large Voyager — main translate(880 175) scale(2.2) ≈ 282px */}
        <svg
          width="282"
          height="282"
          viewBox="0 0 128 128"
          fill="none"
          style={{
            position: "absolute",
            right: 40,
            top: 175,
          }}
        >
          <g transform="rotate(-14 64 64)">
            <path d={HULL} fill="#19C76B" fillRule="evenodd" />
            <path d={RING_L} fill="#19C76B" fillRule="evenodd" />
            <path d={RING_R} fill="#19C76B" fillRule="evenodd" />
            <path d={HAPPY_L} fill="#073B30" fillRule="evenodd" />
            <path d={HAPPY_R} fill="#073B30" fillRule="evenodd" />
          </g>
        </svg>
      </div>
    ),
    { ...size },
  );
}
