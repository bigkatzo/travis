import QRCode from "qrcode";
import { TRAVIS_GET_URL } from "@/lib/get-app";

/** Precomputed QR matrix for https://travis.run/get — real scannable modules. */
const QR = QRCode.create(TRAVIS_GET_URL, { errorCorrectionLevel: "M" });
const SIZE = QR.modules.size;
const CELLS: Array<{ x: number; y: number }> = [];
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    if (QR.modules.get(x, y)) CELLS.push({ x, y });
  }
}

/** Crisp SVG QR for the desktop Get The App floating widget. */
export function TravisGetQr({ className }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className={className}
      role="img"
      aria-label={`QR code linking to ${TRAVIS_GET_URL}`}
      shapeRendering="crispEdges"
    >
      <rect width={SIZE} height={SIZE} fill="#FFFFFF" />
      {CELLS.map(({ x, y }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#042419" />
      ))}
    </svg>
  );
}
