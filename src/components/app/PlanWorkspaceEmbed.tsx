"use client";

/**
 * Full-viewport plan workspace while the address bar stays on `/t/<code>`.
 * Loads `/plan/index.html` (not `/plan`) so legacy `/plan?trip=` → `/t/<code>`
 * redirects do not loop inside the embed.
 */
export function PlanWorkspaceEmbed({
  tripId,
  tab,
}: {
  tripId: string;
  /** Optional plan tab deep link (`votes`, `explore`, …). */
  tab?: string | null;
}) {
  const params = new URLSearchParams();
  params.set("trip", tripId);
  if (tab) params.set("tab", tab);
  const src = `/plan/index.html?${params.toString()}`;

  return (
    <iframe
      src={src}
      title="Trip workspace"
      className="fixed inset-0 z-[100] h-[100dvh] w-full border-0 bg-[#F6F5EF]"
      allow="clipboard-write"
    />
  );
}
