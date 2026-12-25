import { ImageResponse } from "next/og";
import { OG_SUBLINE, SITE_TAGLINE } from "@/lib/seo";

export const alt = "Travis. Travel, made multiplayer.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const VOYAGER_PATH =
  "M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z";

/**
 * Active OG: light cream card (matches public/og-image.png).
 * Flat green alternate lives at public/og-image-green.png + brand/social/og-image-green.svg.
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
        <div
          style={{
            position: "absolute",
            right: -80,
            top: -90,
            width: 420,
            height: 420,
            borderRadius: 999,
            background: "rgba(255, 218, 85, 0.35)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: -70,
            bottom: -110,
            width: 340,
            height: 340,
            borderRadius: 999,
            background: "rgba(101, 184, 245, 0.25)",
          }}
        />
        <div
          style={{
            position: "absolute",
            right: 180,
            bottom: -60,
            width: 240,
            height: 240,
            borderRadius: 999,
            background: "rgba(165, 139, 246, 0.3)",
          }}
        />

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            paddingLeft: 64,
            paddingRight: 400,
            width: "100%",
            height: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <svg width="128" height="128" viewBox="0 0 128 128" fill="none">
              <g transform="rotate(-9 64 64)">
                <path d={VOYAGER_PATH} fill="#19C76B" fillRule="evenodd" />
                <path
                  d="M50 47 A6 6 0 0 1 56 53 V65 A6 6 0 0 1 44 65 V53 A6 6 0 0 1 50 47 Z"
                  fill="#073B30"
                />
                <path
                  d="M78 47 A6 6 0 0 1 84 53 V65 A6 6 0 0 1 72 65 V53 A6 6 0 0 1 78 47 Z"
                  fill="#073B30"
                />
              </g>
            </svg>
            <div
              style={{
                fontSize: 108,
                fontWeight: 800,
                letterSpacing: -3.2,
                color: "#073B30",
                lineHeight: 1,
              }}
            >
              Travis
            </div>
          </div>

          <div
            style={{
              marginTop: 36,
              fontSize: 52,
              fontWeight: 700,
              color: "#073B30",
              letterSpacing: -0.8,
              lineHeight: 1.1,
            }}
          >
            {SITE_TAGLINE}
          </div>
          <div
            style={{
              marginTop: 22,
              fontSize: 32,
              fontWeight: 600,
              color: "#557066",
              lineHeight: 1.3,
              maxWidth: 680,
            }}
          >
            {OG_SUBLINE}
          </div>
        </div>

        <svg
          width="360"
          height="360"
          viewBox="0 0 128 128"
          fill="none"
          style={{
            position: "absolute",
            right: 28,
            top: 135,
          }}
        >
          <g transform="rotate(-14 64 64)">
            <path d={VOYAGER_PATH} fill="#19C76B" fillRule="evenodd" />
            <path
              d="M41 63 Q41 55 48 52 Q50 51 52 52 Q59 55 59 63 Q57 66 54 63 Q50 55 46 63 Q43 66 41 63 Z"
              fill="#073B30"
              fillRule="evenodd"
            />
            <path
              d="M69 63 Q69 55 76 52 Q78 51 80 52 Q87 55 87 63 Q85 66 82 63 Q78 55 74 63 Q71 66 69 63 Z"
              fill="#073B30"
              fillRule="evenodd"
            />
          </g>
        </svg>
      </div>
    ),
    { ...size },
  );
}
