"use client";

import type { IntakeWidgetPayload } from "@/lib/trips/intake-types";
import { DateFlexibilityWidget } from "./widgets/DateFlexibilityWidget";
import { DynamicChipsWidget } from "./widgets/DynamicChipsWidget";
import { GroupMakeupWidget } from "./widgets/GroupMakeupWidget";
import { StayStyleWidget } from "./widgets/StayStyleWidget";

export type TravisChatWidgetAnswer = Record<string, unknown>;

type Props = {
  widget: IntakeWidgetPayload;
  /** Seed group size when known from context. */
  initialTravelerCount?: number;
  onSubmit: (answer: TravisChatWidgetAnswer) => void;
};

/**
 * Surface-agnostic renderer for intake / assistant structured widgets.
 * Used by Create Trip and the Travis chat drawer.
 */
export function TravisChatWidgetRenderer({
  widget,
  initialTravelerCount,
  onSubmit,
}: Props) {
  return (
    <div className="rounded-[1.25rem] border border-[var(--border)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-soft)]">
      {widget.kind === "date_flexibility" ? (
        <DateFlexibilityWidget
          prompt={widget.prompt}
          confirmLabel={widget.confirmLabel}
          onSubmit={(answer) => onSubmit(answer)}
        />
      ) : null}

      {widget.kind === "group_size" ? (
        <GroupMakeupWidget
          prompt={widget.prompt}
          confirmLabel={widget.confirmLabel}
          initialCount={initialTravelerCount}
          onSubmit={(answer) => onSubmit(answer)}
        />
      ) : null}

      {widget.kind === "stay_style" ? (
        <StayStyleWidget
          prompt={widget.prompt}
          confirmLabel={widget.confirmLabel}
          onSubmit={(answer) => onSubmit(answer)}
        />
      ) : null}

      {widget.kind === "multi_select_chips" ||
      widget.kind === "single_select_chips" ? (
        <DynamicChipsWidget
          prompt={widget.prompt}
          options={widget.options || []}
          multi={widget.kind === "multi_select_chips" || widget.multi}
          confirmLabel={widget.confirmLabel}
          onSubmit={(answer) => onSubmit(answer)}
        />
      ) : null}
    </div>
  );
}

/** @deprecated Prefer TravisChatWidgetRenderer. Alias for intake naming. */
export const IntakeWidgetRenderer = TravisChatWidgetRenderer;
