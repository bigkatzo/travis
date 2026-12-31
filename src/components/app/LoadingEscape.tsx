"use client";

import { useEffect, useState } from "react";

/**
 * Guaranteed exit from any loading, splash, or redirect screen.
 * Renders nothing until the screen has been up for `afterMs`, then offers a retry.
 * Does not change how the screen looks before that.
 */
export function LoadingEscape({ afterMs = 15000 }: { afterMs?: number }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setShow(true), afterMs);
    return () => window.clearTimeout(timer);
  }, [afterMs]);

  if (!show) return null;

  return (
    <div
      role="alert"
      className="fixed inset-x-0 bottom-[max(1.75rem,env(safe-area-inset-bottom))] z-[200] flex justify-center px-5"
    >
      <div className="flex flex-col items-center gap-2.5 rounded-[18px] bg-[rgba(4,20,12,0.82)] px-[18px] py-3.5 text-center text-[14px] font-semibold text-[#f7faf8]">
        <p>This is taking longer than usual.</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="whitespace-nowrap rounded-full bg-[#19C76B] px-4 py-2 text-[14px] font-bold text-[#073B30]"
          >
            Try again
          </button>
          <a
            href="/app"
            className="whitespace-nowrap rounded-full bg-white/15 px-4 py-2 text-[14px] font-bold text-[#f7faf8]"
          >
            My Trips
          </a>
        </div>
      </div>
    </div>
  );
}
