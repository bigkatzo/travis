import { describe, expect, it } from "vitest";
import {
  decideCreateGate,
  isUsableCaptainName,
  pickCaptainName,
  shouldAutoCreateAfterAuth,
} from "@/lib/create-trip/auto-create";

describe("create auto-create gate", () => {
  it("rejects placeholder captain names", () => {
    expect(isUsableCaptainName("Captain")).toBe(false);
    expect(isUsableCaptainName("user@email.com")).toBe(false);
    expect(isUsableCaptainName("Arik")).toBe(true);
  });

  it("prefers captured name over session name", () => {
    expect(
      pickCaptainName({ captainName: "Arik", sessionName: "Other" }),
    ).toBe("Arik");
    expect(pickCaptainName({ captainName: "", sessionName: "Maya" })).toBe(
      "Maya",
    );
  });

  it("routes approve into create, login, or need_name without a name step", () => {
    expect(
      decideCreateGate({
        isAuthenticated: true,
        captainName: "Arik",
      }),
    ).toEqual({ action: "create", captainName: "Arik" });
    expect(
      decideCreateGate({
        isAuthenticated: false,
        captainName: "Arik",
      }),
    ).toEqual({ action: "login", captainName: "Arik" });
    expect(
      decideCreateGate({
        isAuthenticated: true,
        sessionName: "Maya",
      }),
    ).toEqual({ action: "create", captainName: "Maya" });
    expect(
      decideCreateGate({
        isAuthenticated: false,
        captainName: "",
        sessionName: "",
      }),
    ).toEqual({ action: "need_name" });
  });

  it("auto-creates once after auth when draft asked for create_trip", () => {
    expect(
      shouldAutoCreateAfterAuth({
        isAuthenticated: true,
        resumeAction: "create_trip",
        hasBrief: true,
        captainName: "Arik",
      }),
    ).toEqual({ create: true, needName: false, captainName: "Arik" });

    expect(
      shouldAutoCreateAfterAuth({
        isAuthenticated: true,
        resumeAction: "create_trip",
        hasBrief: true,
        sessionName: "Maya",
      }),
    ).toEqual({ create: true, needName: false, captainName: "Maya" });

    expect(
      shouldAutoCreateAfterAuth({
        isAuthenticated: true,
        resumeAction: "create_trip",
        hasBrief: true,
        captainName: "",
      }),
    ).toEqual({ create: false, needName: true, captainName: "" });

    expect(
      shouldAutoCreateAfterAuth({
        isAuthenticated: true,
        resumeAction: "continue_chat",
        hasBrief: true,
        captainName: "Arik",
      }),
    ).toEqual({ create: false, needName: false, captainName: "" });

    expect(
      shouldAutoCreateAfterAuth({
        isAuthenticated: false,
        resumeAction: "create_trip",
        hasBrief: true,
        captainName: "Arik",
      }),
    ).toEqual({ create: false, needName: false, captainName: "" });
  });
});
