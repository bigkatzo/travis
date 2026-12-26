"use client";

import { useEffect, useRef } from "react";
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
  footer?: React.ReactNode;
  className?: string;
  /** Optional external composer input ref for gesture-time focus. */
  composerInputRef?: React.RefObject<HTMLTextAreaElement | null>;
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

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const grew = messages.length >= lastMsgCountRef.current;
    lastMsgCountRef.current = messages.length;
    const force =
      grew || drafting || Boolean(activeWidget) || stickToBottomRef.current;
    if (!force) return;
    stickToBottomRef.current = true;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    try {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: reduce ? "auto" : "smooth",
      });
    } catch {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, activeWidget, drafting]);

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${className}`}>
      <div
        ref={listRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-1 pb-3"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        {messages.map((m, i) => (
          <TravisChatBubble
            key={m.id || `${m.role}-${i}-${m.content.slice(0, 24)}`}
            role={m.role}
            content={m.content}
            expression={m.role === "assistant" ? "celebrating" : undefined}
          />
        ))}

        {drafting ? (
          <TravisChatBubble
            role="assistant"
            content="One sec..."
            expression="thinking"
          />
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
        <div className="shrink-0 space-y-2 pt-1">
          {footer}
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
