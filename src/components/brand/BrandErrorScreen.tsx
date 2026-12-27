"use client";

import Link from "next/link";
import { Travis } from "@/components/travis/Travis";
import type { TravisExpression } from "@/lib/types";

type Action = {
  label: string;
  href?: string;
  onClick?: () => void;
  primary?: boolean;
};

type Props = {
  badge?: string;
  title: string;
  body: string;
  expression?: TravisExpression;
  actions: Action[];
  /** When true, fill the viewport (global-error document). */
  fullDocument?: boolean;
};

/**
 * Minimalist Travis-branded error / empty state.
 * Light: #F6F5EF canvas, #073B30 ink. Dark: #171921 / #222531.
 * Official green mark, no boxed border around the mascot.
 */
export function BrandErrorScreen({
  badge,
  title,
  body,
  expression = "searching",
  actions,
  fullDocument = false,
}: Props) {
  const shell = fullDocument ? "min-h-dvh" : "min-h-dvh";

  return (
    <main
      className={`relative flex ${shell} flex-col items-center justify-center overflow-hidden px-6 py-16 text-center`}
      style={{
        background:
          "color-mix(in srgb, var(--error-canvas, #F6F5EF) 100%, transparent)",
        color: "var(--error-ink, #073B30)",
      }}
    >
      <style>{`
        :root {
          --error-canvas: #F6F5EF;
          --error-ink: #073B30;
          --error-muted: color-mix(in srgb, #073B30 58%, #F6F5EF);
          --error-chip: color-mix(in srgb, #073B30 8%, #F6F5EF);
          --error-secondary-bg: color-mix(in srgb, #073B30 6%, #F6F5EF);
          --error-secondary-border: color-mix(in srgb, #073B30 14%, #F6F5EF);
          --error-glow: color-mix(in srgb, #19C76B 18%, transparent);
        }
        html[data-theme="dark"] {
          --error-canvas: #171921;
          --error-ink: #F6F5EF;
          --error-muted: color-mix(in srgb, #F6F5EF 62%, #171921);
          --error-chip: #222531;
          --error-secondary-bg: #222531;
          --error-secondary-border: color-mix(in srgb, #F6F5EF 12%, #222531);
          --error-glow: color-mix(in srgb, #19C76B 22%, transparent);
        }
        @media (prefers-color-scheme: dark) {
          html:not([data-theme="light"]) {
            --error-canvas: #171921;
            --error-ink: #F6F5EF;
            --error-muted: color-mix(in srgb, #F6F5EF 62%, #171921);
            --error-chip: #222531;
            --error-secondary-bg: #222531;
            --error-secondary-border: color-mix(in srgb, #F6F5EF 12%, #222531);
            --error-glow: color-mix(in srgb, #19C76B 22%, transparent);
          }
        }
      `}</style>

      <div
        className="pointer-events-none absolute inset-0 opacity-90"
        style={{
          background:
            "radial-gradient(ellipse 70% 45% at 50% 28%, var(--error-glow), transparent 70%)",
        }}
        aria-hidden
      />

      <div className="relative z-10 flex w-full max-w-sm flex-col items-center">
        <Travis
          size={88}
          expression={expression}
          pose="hover"
          color="#19C76B"
          animate={false}
          className="drop-shadow-[0_12px_28px_rgba(25,199,107,0.22)]"
        />

        {badge ? (
          <span
            className="mt-8 inline-flex items-center rounded-full px-3 py-1 text-[11px] font-bold tracking-[0.16em] uppercase"
            style={{
              background: "var(--error-chip)",
              color: "var(--error-muted)",
            }}
          >
            {badge}
          </span>
        ) : null}

        <h1 className="mt-4 font-display text-[1.75rem] font-extrabold tracking-tight sm:text-[2rem]">
          {title}
        </h1>
        <p
          className="mt-2 max-w-[18rem] text-[15px] leading-relaxed"
          style={{ color: "var(--error-muted)" }}
        >
          {body}
        </p>

        <div className="mt-8 flex w-full flex-col gap-2.5 sm:flex-row sm:justify-center">
          {actions.map((action) => {
            const className =
              "inline-flex h-11 items-center justify-center rounded-full px-5 text-[14px] font-bold transition active:scale-[0.98] " +
              (action.primary
                ? "bg-[#19C76B] text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] hover:brightness-105"
                : "");
            const secondaryStyle = action.primary
              ? undefined
              : {
                  background: "var(--error-secondary-bg)",
                  color: "var(--error-ink)",
                  border: "1px solid var(--error-secondary-border)",
                };

            if (action.href) {
              return (
                <Link
                  key={action.label}
                  href={action.href}
                  className={className + (action.primary ? "" : " border")}
                  style={secondaryStyle}
                >
                  {action.label}
                </Link>
              );
            }

            return (
              <button
                key={action.label}
                type="button"
                onClick={action.onClick}
                className={className + (action.primary ? "" : " border")}
                style={secondaryStyle}
              >
                {action.label}
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
}
