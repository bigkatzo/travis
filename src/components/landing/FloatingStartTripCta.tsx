"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Travis } from "@/components/travis/Travis";

const CTA_HREF = "/app/create?new=1";
const SHOW_THRESHOLD = 0.35;
const CLOSING_CTA_THRESHOLD = 0.85;
const FOOTER_HIDE_OFFSET_PX = 24;
const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

/**
 * Mobile-only floating bottom CTA. Hidden through the hero and purple
 * Meet Travis band; fades in once that section scrolls past ~35% of the viewport.
 * Hides again when the closing CTA or footer enters view so links stay tappable.
 */
export function FloatingStartTripCta() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let raf = 0;
    let meetEl: HTMLElement | null = null;
    let closingEl: HTMLElement | null = null;
    let footerEl: HTMLElement | null = null;

    const resolveMeet = () => {
      meetEl = document.getElementById("meet-travis");
      return meetEl;
    };

    const resolveClosing = () => {
      closingEl =
        document.getElementById("start") ??
        document.querySelector<HTMLElement>('[data-benefit="closing"]');
      return closingEl;
    };

    const resolveFooter = () => {
      footerEl = document.querySelector("footer");
      return footerEl;
    };

    const nearClosingOrFooter = () => {
      const footer = footerEl ?? resolveFooter();
      if (footer) {
        const footerTop = footer.getBoundingClientRect().top;
        if (footerTop <= window.innerHeight - FOOTER_HIDE_OFFSET_PX) {
          return true;
        }
      }

      const closing = closingEl ?? resolveClosing();
      if (closing) {
        const closingTop = closing.getBoundingClientRect().top;
        if (closingTop <= window.innerHeight * CLOSING_CTA_THRESHOLD) {
          return true;
        }
      }

      return false;
    };

    const sync = () => {
      raf = 0;
      const el = meetEl ?? resolveMeet();
      if (!el) {
        setVisible(false);
        return;
      }
      const pastMeet =
        el.getBoundingClientRect().bottom <= window.innerHeight * SHOW_THRESHOLD;
      setVisible(pastMeet && !nearClosingOrFooter());
    };

    const onScrollOrResize = () => {
      if (raf) return;
      raf = requestAnimationFrame(sync);
    };

    resolveMeet();
    resolveClosing();
    resolveFooter();
    sync();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, []);

  return (
    <div
      className="pointer-events-none fixed z-40 md:hidden"
      style={{
        left: "50%",
        bottom: "calc(16px + env(safe-area-inset-bottom))",
        transform: "translateX(-50%)",
      }}
      aria-hidden={!visible}
    >
      <Link
        href={CTA_HREF}
        aria-label="Start trip"
        tabIndex={visible ? 0 : -1}
        className={`inline-flex items-center gap-[10px] rounded-full border border-[rgba(10,35,24,0.06)] bg-[rgba(255,255,255,0.92)] py-[5px] pl-[14px] pr-[5px] shadow-[0_10px_30px_rgba(10,35,24,0.14),0_1px_3px_rgba(10,35,24,0.08)] backdrop-blur-[14px] transition-[opacity,transform] duration-[240ms] active:scale-[0.98] ${
          visible
            ? "pointer-events-auto translate-y-0 opacity-100"
            : "pointer-events-none translate-y-4 opacity-0"
        }`}
        style={{
          WebkitBackdropFilter: "blur(14px)",
          transitionTimingFunction: EASE,
        }}
      >
        <span className="inline-flex shrink-0 items-center justify-center" aria-hidden>
          <Travis size={26} expression="idle" pose="hover" color="#19C76B" animate={false} />
        </span>
        <span className="inline-flex whitespace-nowrap rounded-full bg-[#19C76B] px-5 py-2.5 text-[15px] font-bold tracking-tight text-[#042516]">
          Start trip
        </span>
      </Link>
    </div>
  );
}
