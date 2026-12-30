import { beforeEach, vi } from "vitest";

type Input = { schema?: unknown; system: string; prompt: string; models?: string[] };

export const intakeModel = ({
  configured: true,
  extract: {} as Record<string, unknown>,
  reply: "",
  chips: [] as string[],
  flags: "ready=false; aha=false; guide=false; focus=-",
  sequence: 0,
  structured: [] as Input[],
  voice: [] as Input[],
});

export function resetIntakeModel() {
  intakeModel.configured = true;
  intakeModel.extract = {};
  intakeModel.reply = "";
  intakeModel.chips = [];
  intakeModel.flags = "ready=false; aha=false; guide=false; focus=-";
  intakeModel.structured = [];
  intakeModel.voice = [];
}

export async function mockGateway(original: () => Promise<typeof import("@/lib/ai/gateway")>) {
  const actual = await (original as <T>() => Promise<T>)<typeof import("@/lib/ai/gateway")>();
  return {
    ...actual,
    isAiGatewayConfigured: () => intakeModel.configured,
    assertAiGatewayConfigured: () => {
      if (!intakeModel.configured) throw new Error("ai-gateway-not-configured");
    },
    generateStructured: vi.fn(async (input: Input) => {
      if (!intakeModel.configured) throw new Error("ai-gateway-not-configured");
      intakeModel.structured.push(input);
      let parsed: Record<string, unknown> = {};
      try { parsed = JSON.parse(input.prompt); } catch { /* Non-JSON prompts are not expected here. */ }
      let object: unknown;
      if ("conversation" in parsed && "priorProfileSummary" in parsed) {
        object = {
          destination: null, origin: null, originFlexible: null, origins: null,
          dates: null, travelersCount: null, travelerMix: null, guestRoster: null,
          budgetAmount: null, budgetScope: null, budgetTier: null, stayStyle: null,
          stayDynamic: null, separateHotelsOk: null, splurgeFocus: null,
          dailyRhythm: null, discoveryStyle: null, vibe: null, occasion: null,
          spendingStyle: null, userRecommendations: null, dietary: null,
          mustDos: null, mustNots: null, plannedScheduleHasPlans: null,
          plannedScheduleNotes: null, wishList: null, anchorEvents: null,
          interests: null, flightType: null, flightLegs: null, cityStops: null,
          ...intakeModel.extract,
        };
      } else if (typeof parsed.city === "string") {
        const city = parsed.city;
        const names = /rio/i.test(city)
          ? (parsed.areaFocus ? [String(parsed.areaFocus), "Lapa", "Botafogo"] : ["Ipanema", "Santa Teresa", "Lapa"])
          : ["Central district", "Riverside district", "Old town"];
        object = {
          city,
          overview: `Neighborhoods to consider in ${city}.`,
          areas: [...new Set(names)].map((name, i) => ({
            name, lat: 10 + i / 100, lng: 10 + i / 100,
            vibe: "Local streets and restaurants", bestFor: "Walking and dining",
            photoQuery: `${name} ${city}`,
          })),
          whatsappPollOptions: [...new Set(names)],
        };
      } else {
        throw new Error("Unexpected structured model call in offline intake test");
      }
      return {
        object, model: "mock-model", tier: "structured", latencyMs: 1,
        usage: { inputTokens: undefined, outputTokens: undefined },
        costMicrocents: 0, attempts: [],
      };
    }),
    generateTravisText: vi.fn(async (input: Input) => {
      if (!intakeModel.configured) throw new Error("ai-gateway-not-configured");
      intakeModel.voice.push(input);
      intakeModel.sequence += 1;
      const questions = [
        "Who else is coming, and what are you celebrating?",
        "How do you all know each other?",
        "What kind of evenings does your group enjoy?",
        "Is there anything in particular you want to do together?",
      ];
      const reply = intakeModel.reply || questions[(intakeModel.sequence - 1) % questions.length]!;
      const text = [
        `REPLY: ${reply}`,
        ...intakeModel.chips.map((chip, i) => `CHIP${i + 1}: ${chip}`),
        `FLAGS: ${intakeModel.flags}`,
      ].join("\n");
      return {
        text, model: "mock-model", tier: "fast", latencyMs: 1,
        usage: { inputTokens: undefined, outputTokens: undefined },
        costMicrocents: 0, attempts: [],
      };
    }),
  };
}

export async function mockResearch(original: () => Promise<typeof import("@/lib/browse/research")>) {
  const actual = await (original as <T>() => Promise<T>)<typeof import("@/lib/browse/research")>();
  return {
    ...actual,
    searchWeb: vi.fn(async () => ({ hits: [], costMicrocents: 0 })),
    researchForTurn: vi.fn(async (input: { prior?: unknown[] }) => ({
      research: actual.sanitizeResearch(input.prior), costMicrocents: 0,
    })),
    fetchPageWithFallback: vi.fn(async () => { throw new Error("Offline intake test"); }),
  };
}

beforeEach(() => resetIntakeModel());
