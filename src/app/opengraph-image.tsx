import { ImageResponse } from "next/og";
import { OG_SUBLINE, SITE_TAGLINE } from "@/lib/seo";

export const alt = "Travis. Travel, made multiplayer.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Iconic 1200×630 share card: flat Travis green, white Voyager, bold wordmark. */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "72px 80px",
          background: "#19C76B",
          color: "#FFFFFF",
          fontFamily: "Sora, Nunito, system-ui, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <svg
            width="132"
            height="132"
            viewBox="0 0 128 128"
            fill="none"
            style={{ flexShrink: 0 }}
          >
            <g transform="rotate(-9 64 64)">
              <path
                d="M64 19 C84.3 19 100.2 32.8 104.5 52.6 Q105 54.5 107.2 55.2 C117 58.8 123 64 123 70 C123 76.2 115.9 82.3 103.7 86 Q101.6 86.6 100.6 88.5 C93.4 102.5 80.6 110 64 110 C47.4 110 34.6 102.5 27.4 88.5 Q26.4 86.6 24.3 86 C12.1 82.3 5 76.2 5 70 C5 64 11 58.8 20.8 55.2 Q23 54.5 23.5 52.6 C27.8 32.8 43.7 19 64 19 Z M22.2 63 C16.1 65.5 13 68 13 70 C13 72.1 16.5 74.9 23.3 77.4 Q22 70 22.2 63 Z M105.8 63 C111.9 65.5 115 68 115 70 C115 72.1 111.5 74.9 104.7 77.4 Q106 70 105.8 63 Z"
                fill="#FFFFFF"
                fillRule="evenodd"
              />
              <path
                d="M50 47 A6 6 0 0 1 56 53 V65 A6 6 0 0 1 44 65 V53 A6 6 0 0 1 50 47 Z"
                fill="#19C76B"
              />
              <path
                d="M78 47 A6 6 0 0 1 84 53 V65 A6 6 0 0 1 72 65 V53 A6 6 0 0 1 78 47 Z"
                fill="#19C76B"
              />
            </g>
          </svg>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div
              style={{
                fontSize: 96,
                fontWeight: 800,
                letterSpacing: -3.5,
                lineHeight: 0.95,
              }}
            >
              Travis
            </div>
            <div
              style={{
                fontSize: 36,
                fontWeight: 600,
                letterSpacing: -0.6,
                opacity: 0.95,
              }}
            >
              {SITE_TAGLINE}
            </div>
          </div>
        </div>
        <div
          style={{
            marginTop: 48,
            maxWidth: 920,
            fontSize: 28,
            fontWeight: 600,
            letterSpacing: -0.4,
            lineHeight: 1.35,
            opacity: 0.92,
          }}
        >
          {OG_SUBLINE}
        </div>
      </div>
    ),
    { ...size },
  );
}
