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
};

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
  composerPlaceholder = "Type a reply...",
  hideComposer = false,
  footer,
  className = "",
}: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, activeWidget, drafting]);

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${className}`}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-1 pb-3">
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

        <div ref={bottomRef} />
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
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** @deprecated Prefer TravisChatThread. */
export const IntakeThread = TravisChatThread;
