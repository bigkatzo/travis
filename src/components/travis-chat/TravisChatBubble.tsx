"use client";

import type { ReactNode } from "react";
import { Travis } from "@/components/travis/Travis";
import type { TravisExpression } from "@/lib/types";

type Props = {
  role: "user" | "assistant";
  content: string;
  expression?: TravisExpression;
  showAvatar?: boolean;
  /** Optional inline card under the assistant bubble (e.g. Area Guide). */
  children?: ReactNode;
};

export function TravisChatBubble({
  role,
  content,
  expression = "celebrating",
  showAvatar = true,
  children,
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
          <Travis size={36} expression={expression} pose="hover" />
        </div>
      ) : (
        <div className="w-9 shrink-0" />
      )}
      <div className="flex min-w-0 max-w-[min(100%,28rem)] flex-1 flex-col gap-2.5">
        <div className="rounded-2xl rounded-tl-md bg-[var(--card)] px-4 py-2.5 text-[15px] font-medium leading-snug text-[var(--foreground)] shadow-[var(--shadow-soft)]">
          {content}
        </div>
        {children}
      </div>
    </div>
  );
}
