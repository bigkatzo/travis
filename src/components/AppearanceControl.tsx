"use client";

import { useEffect, useState } from "react";
import {
  applyTheme,
  readThemePreference,
  type ThemePreference,
} from "@/lib/theme";

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function AppearanceControl({ className = "" }: { className?: string }) {
  const [pref, setPref] = useState<ThemePreference>("system");

  useEffect(() => {
    setPref(readThemePreference());
    applyTheme();
    const onTheme = () => setPref(readThemePreference());
    window.addEventListener("travis:theme", onTheme);
    return () => window.removeEventListener("travis:theme", onTheme);
  }, []);

  return (
    <div className={className}>
      <p className="text-sm font-bold text-[var(--foreground)]">Appearance</p>
      <div
        className="mt-3 grid grid-cols-3 gap-1 rounded-[14px] border border-[var(--border)] bg-[var(--muted)] p-1"
        role="group"
        aria-label="Appearance"
      >
        {OPTIONS.map((opt) => {
          const active = pref === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              className={`rounded-[11px] px-2 py-2 text-[13px] font-bold transition ${
                active
                  ? "bg-[var(--card)] text-[var(--foreground)] shadow-sm dark:bg-[#3E4558] dark:text-[#F3F5FA] dark:shadow-[0_1px_3px_rgba(0,0,0,0.35)]"
                  : "bg-transparent text-[var(--muted-foreground)]"
              }`}
              onClick={() => {
                applyTheme(opt.value);
                setPref(opt.value);
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
