"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Travis } from "@/components/travis/Travis";
import type { TravisExpression } from "@/lib/types";
import {
  computeBubbleDelays,
  splitIntoChatBubbles,
} from "@/lib/ai/humanize-reply";

type Props = {
  role: "user" | "assistant";
  content: string;
  expression?: TravisExpression;
  showAvatar?: boolean;
  /** Optional inline card under the assistant bubble (e.g. Area Guide). */
  children?: ReactNode;
  /** Pace multi-bubble reveal for new assistant replies. */
  paced?: boolean;
};

/**
 * Shared Travis chat bubble. Assistant replies can split into short
 * friend-texting bubbles with a light typing delay between them.
 */
export function TravisChatBubble({
  role,
  content,
  expression = "celebrating",
  showAvatar = true,
  children,
  paced = false,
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

  const { bubbles, delays, contentKey } = useMemo(() => {
    const b = paced ? splitIntoChatBubbles(content) : [content];
    const d = paced ? computeBubbleDelays(b) : b.map(() => 0);
    return { bubbles: b, delays: d, contentKey: `${paced ? "p" : "s"}:${content}` };
  }, [content, paced]);

  return (
    <AssistantBubbles
      bubbles={bubbles}
      delays={delays}
      contentKey={contentKey}
      expression={expression}
      showAvatar={showAvatar}
    >
      {children}
    </AssistantBubbles>
  );
}

function AssistantBubbles({
  bubbles,
  delays,
  contentKey,
  expression,
  showAvatar,
  children,
}: {
  bubbles: string[];
  delays: number[];
  contentKey: string;
  expression: TravisExpression;
  showAvatar: boolean;
  children?: ReactNode;
}) {
  const [visibleCount, setVisibleCount] = useState(
    delays.every((d) => d === 0) ? bubbles.length : 1,
  );

  useEffect(() => {
    if (delays.every((d) => d === 0) || bubbles.length <= 1) {
      setVisibleCount(bubbles.length);
      return;
    }
    setVisibleCount(1);
    const timers: number[] = [];
    let cumulative = 0;
    for (let i = 1; i < bubbles.length; i++) {
      cumulative += delays[i] || 320;
      const count = i + 1;
      timers.push(
        window.setTimeout(() => {
          setVisibleCount(count);
        }, cumulative),
      );
    }
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey]);

  const shown = bubbles.slice(0, Math.max(1, visibleCount));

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
      <div className="flex min-w-0 max-w-[min(100%,28rem)] flex-1 flex-col gap-2">
        {shown.map((text, i) => (
          <div
            key={`${i}-${text.slice(0, 24)}`}
            className="rounded-2xl rounded-tl-md bg-[var(--card)] px-4 py-2.5 text-[15px] font-medium leading-snug text-[var(--foreground)] shadow-[var(--shadow-soft)]"
          >
            {text}
          </div>
        ))}
        {visibleCount >= bubbles.length ? children : null}
      </div>
    </div>
  );
}
