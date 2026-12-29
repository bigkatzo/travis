"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Travis } from "@/components/travis/Travis";
import type {
  IntakeChatMessage,
  IntakeWidgetPayload,
} from "@/lib/trips/intake-types";
import { TravisChatBubble } from "./TravisChatBubble";
import {
  TravisChatWidgetRenderer,
  type TravisChatWidgetAnswer,
} from "./TravisChatWidgetRenderer";
import { TravisChatComposer } from "./TravisChatComposer";

export type TravisChatThreadMessage = IntakeChatMessage & {
  id?: string;
  /** Optional inline render slot under an assistant bubble. */
  inlineCard?: ReactNode;
};

type Props = {
  messages: TravisChatThreadMessage[];
  activeWidget?: IntakeWidgetPayload | null;
  /** Hide the active widget after submit / when ready. */
  widgetDisabled?: boolean;
  initialTravelerCount?: number;
  drafting?: boolean;
  composerValue: string;
  onComposerChange: (value: string) => void;
  onSendMessage: () => void;
  onWidgetSubmit: (answer: TravisChatWidgetAnswer) => void;
  composerPlaceholder?: string;
  /** Hide the sticky composer (e.g. blueprint preview above a card). */
  hideComposer?: boolean;
  /** Optional footer slot (e.g. Skip to plan). */
  footer?: ReactNode;
  className?: string;
  /** Optional external composer input ref for gesture-time focus. */
  composerInputRef?: RefObject<HTMLTextAreaElement | null>;
};

const NEAR_BOTTOM_PX = 96;

/**
 * Shared Travis chat thread: bubbles + inline widget + sticky composer.
 * Used by Create Trip intake and the Travis dock chat drawer.
 */
export function TravisChatThread({
  messages,
  activeWidget = null,
  widgetDisabled = false,
  initialTravelerCount,
  drafting = false,
  composerValue,
  onComposerChange,
  onSendMessage,
  onWidgetSubmit,
  composerPlaceholder = "Ask Travis anything",
  hideComposer = false,
  footer,
  className = "",
  composerInputRef,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const lastMsgCountRef = useRef(messages.length);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const onScroll = () => {
      stickToBottomRef.current =
        el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const prevDraftingRef = useRef(drafting);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const grew = messages.length > lastMsgCountRef.current;
    const startedDrafting = drafting && !prevDraftingRef.current;
    lastMsgCountRef.current = messages.length;
    prevDraftingRef.current = drafting;

    if (!grew && !startedDrafting && !activeWidget) return;

    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduce ? "auto" : "smooth";

    const newest = grew ? messages[messages.length - 1] : null;
    if (newest && newest.role === "assistant") {
      // Pin to the start of the new assistant reply so the user reads top-down
      // instead of jumping past the text into an inline card.
      const target = el.querySelector<HTMLElement>(
        `[data-chat-msg-idx="${messages.length - 1}"]`,
      );
      if (target) {
        stickToBottomRef.current = false;
        const top = Math.max(0, target.offsetTop - 8);
        try {
          el.scrollTo({ top, behavior });
        } catch {
          el.scrollTop = top;
        }
        return;
      }
    }

    if (!grew && !startedDrafting && !stickToBottomRef.current) return;
    stickToBottomRef.current = true;
    try {
      el.scrollTo({ top: el.scrollHeight, behavior });
    } catch {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, activeWidget, drafting]);

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${className}`}>
      <div
        ref={listRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-1 pb-3"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        {messages.map((m, i) => (
          <div
            key={m.id || `${m.role}-${i}-${m.content.slice(0, 24)}`}
            data-chat-msg-idx={i}
          >
            <TravisChatBubble
              role={m.role}
              content={m.content}
              expression={m.role === "assistant" ? "celebrating" : undefined}
              paced={
                m.role === "assistant" &&
                i === messages.length - 1 &&
                !drafting
              }
            >
              {m.role === "assistant" ? m.inlineCard : null}
            </TravisChatBubble>
          </div>
        ))}

        {drafting ? (
          <div
            className="flex items-start gap-2.5"
            aria-live="polite"
            aria-label="Travis is typing"
          >
            <div className="relative mt-0.5 shrink-0">
              <div
                aria-hidden
                className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[color-mix(in_srgb,#19C76B_18%,transparent)] blur-lg"
              />
              <Travis size={36} expression="thinking" pose="hover" />
            </div>
            <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md bg-[var(--card)] px-4 py-3 shadow-[var(--shadow-soft)]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--muted-foreground)]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--muted-foreground)] [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--muted-foreground)] [animation-delay:300ms]" />
            </div>
          </div>
        ) : null}

        {activeWidget && !widgetDisabled && !drafting ? (
          <div className="pl-11">
            <TravisChatWidgetRenderer
              widget={activeWidget}
              initialTravelerCount={initialTravelerCount}
              onSubmit={onWidgetSubmit}
            />
          </div>
        ) : null}
      </div>

      {!hideComposer || footer ? (
        <div className="shrink-0 space-y-2 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1">
          {!drafting ? footer : null}
          {!hideComposer ? (
            <TravisChatComposer
              value={composerValue}
              onChange={onComposerChange}
              onSend={onSendMessage}
              placeholder={composerPlaceholder}
              disabled={drafting}
              compact
              inputRef={composerInputRef}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** @deprecated Prefer TravisChatThread. */
export const IntakeThread = TravisChatThread;
