"use client";

import { Voyager } from "@/components/voyager/Voyager";
import type { VoyagerExpression } from "@/lib/types";

type Props = {
  role: "user" | "assistant";
  content: string;
  expression?: VoyagerExpression;
  showAvatar?: boolean;
};

export function TravisChatBubble({
  role,
  content,
  expression = "celebrating",
  showAvatar = true,
}: Props) {
  if (role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-[#19C76B] px-4 py-2.5 text-[15px] font-medium leading-snug text-[#071A12]">
          {content}
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2.5">
      {showAvatar ? (
        <div className="relative mt-0.5 shrink-0">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,#19C76B_18%,transparent)] blur-lg"
          />
          <Voyager size={36} expression={expression} pose="hover" />
        </div>
      ) : (
        <div className="w-9 shrink-0" />
      )}
      <div className="max-w-[85%] rounded-2xl rounded-tl-md bg-[var(--card)] px-4 py-2.5 text-[15px] font-medium leading-snug text-[var(--foreground)] shadow-[var(--shadow-soft)]">
        {content}
      </div>
    </div>
  );
}
