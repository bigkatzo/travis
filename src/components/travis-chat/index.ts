/** Shared Travis Chat component kit (Create Trip + dock chat drawer). */

export { TravisChatBubble } from "./TravisChatBubble";
export { TravisChatComposer } from "./TravisChatComposer";
export { TravisChatHero, DEST_PLACEHOLDERS } from "./TravisChatHero";
export {
  TravisChatThread,
  IntakeThread,
  type TravisChatThreadMessage,
} from "./TravisChatThread";
export {
  TravisChatWidgetRenderer,
  IntakeWidgetRenderer,
  type TravisChatWidgetAnswer,
} from "./TravisChatWidgetRenderer";

export { DateFlexibilityWidget } from "./widgets/DateFlexibilityWidget";
export type { DateFlexibilityAnswer } from "./widgets/DateFlexibilityWidget";
export { GroupMakeupWidget } from "./widgets/GroupMakeupWidget";
export type { GroupMakeupAnswer } from "./widgets/GroupMakeupWidget";
export { StayStyleWidget } from "./widgets/StayStyleWidget";
export type { StayStyleAnswer } from "./widgets/StayStyleWidget";
export { DynamicChipsWidget } from "./widgets/DynamicChipsWidget";
export type { DynamicChipsAnswer } from "./widgets/DynamicChipsWidget";

/** Memory helpers for loading trip context into any Travis chat surface. */
export {
  loadTravisChatMemory,
  recallTripMemories,
  type TripMemorySnapshot,
} from "@/lib/trips/trip-memory";
