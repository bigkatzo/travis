import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRAVIS_EMAIL_FROM,
  EMAIL_BRAND,
  escapeHtml,
  resolveTravisEmailFrom,
  renderBookingConfirmationEmail,
  renderMagicLinkEmail,
  renderOtpSignInEmail,
  renderPasswordResetEmail,
  renderTripInviteEmail,
  renderTripUpdateEmail,
  type TravisEmailContent,
} from "@/lib/email";

const EM_DASH = "\u2014";

/** Colors present in every Travis email shell. */
const SHELL_BRAND_COLORS = [
  EMAIL_BRAND.canvas,
  EMAIL_BRAND.card,
  EMAIL_BRAND.ink,
  EMAIL_BRAND.muted,
  EMAIL_BRAND.accent,
  EMAIL_BRAND.cardBorder,
] as const;

function expectValidEmail(content: TravisEmailContent) {
  expect(content.subject.trim().length).toBeGreaterThan(0);
  expect(content.html).toContain("<!DOCTYPE html>");
  expect(content.html).toContain("</html>");
  expect(content.text.trim().length).toBeGreaterThan(0);

  const combined = `${content.subject}\n${content.html}\n${content.text}`;
  expect(combined).not.toContain(EM_DASH);
  expect(combined).not.toContain("Everyone on the same wavelength.");
  expect(combined.toLowerCase()).not.toContain("voyager");
  // Leader as trip role is banned; keep Captain language instead.
  expect(combined).not.toMatch(/\bLeader\b/);

  for (const color of SHELL_BRAND_COLORS) {
    expect(content.html).toContain(color);
  }
}

describe("resolveTravisEmailFrom", () => {
  it("defaults to Travis <hello@travis.run>", () => {
    expect(resolveTravisEmailFrom({})).toBe(DEFAULT_TRAVIS_EMAIL_FROM);
    expect(DEFAULT_TRAVIS_EMAIL_FROM).toBe("Travis <hello@travis.run>");
  });

  it("prefers TRAVIS_EMAIL_FROM over RESEND_FROM_EMAIL", () => {
    expect(
      resolveTravisEmailFrom({
        TRAVIS_EMAIL_FROM: "Travis <custom@travis.run>",
        RESEND_FROM_EMAIL: "Travis <other@travis.run>",
      }),
    ).toBe("Travis <custom@travis.run>");
  });

  it("falls back to RESEND_FROM_EMAIL", () => {
    expect(
      resolveTravisEmailFrom({
        RESEND_FROM_EMAIL: "Travis <resend@travis.run>",
      }),
    ).toBe("Travis <resend@travis.run>");
  });
});

describe("escapeHtml", () => {
  it("escapes unsafe HTML characters", () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;",
    );
  });
});

describe("email templates", () => {
  it("renderOtpSignInEmail renders friendly spaced code", () => {
    const email = renderOtpSignInEmail({
      code: "123456",
      expiresMinutes: 5,
      recipientName: "Alex",
    });
    expectValidEmail(email);
    expect(email.html).toContain("123 456");
    expect(email.html).toContain("letter-spacing");
    expect(email.text).toContain("123 456");
    expect(email.text).toContain("Hey Alex");
    expect(email.subject).toContain("sign-in code");
  });

  it("renderOtpSignInEmail includes 1-click confirm button and code together", () => {
    const confirmUrl =
      "https://travis.run/api/auth/otp-click?t=abc.def%2Bghi";
    const email = renderOtpSignInEmail({
      code: "654321",
      expiresMinutes: 5,
      recipientName: "Sam",
      confirmUrl,
    });
    expectValidEmail(email);
    expect(email.html).toContain("Confirm &amp; sign in");
    expect(email.html).toContain(confirmUrl);
    expect(email.html).toContain("654 321");
    expect(email.text).toContain(`Confirm & sign in: ${confirmUrl}`);
    expect(email.text).toContain("654 321");
    expect(email.html).toContain(EMAIL_BRAND.accent);
    // URL encoding in the query string is preserved as provided.
    expect(email.html).toContain("t=abc.def%2Bghi");
  });

  it("auth emails hide the raw link in HTML but keep it in plain text", () => {
    const confirmUrl = "https://travis.run/api/auth/otp-click?t=abc.def%2Bghi";
    const otp = renderOtpSignInEmail({
      code: "654321",
      expiresMinutes: 5,
      recipientName: "Sam",
      confirmUrl,
    });
    expect(otp.html).toContain("Confirm &amp; sign in");
    expect(otp.html).toContain("654 321");
    expect(otp.html).not.toContain("Or open this confirm link:");
    // The button href is the only place the URL appears; it is never shown as text.
    expect(otp.html).not.toContain(">" + confirmUrl);
    expect(otp.text).toContain(confirmUrl);

    const magicUrl = "https://travis.run/api/auth/magic-link/verify?token=abc";
    const magic = renderMagicLinkEmail({ url: magicUrl, expiresMinutes: 10 });
    expect(magic.html).not.toContain("Or paste this link into your browser:");
    expect(magic.html).not.toContain(">" + magicUrl);
    expect(magic.text).toContain(magicUrl);

    const resetUrl = "https://travis.run/api/auth/reset-password?token=xyz";
    const reset = renderPasswordResetEmail({ url: resetUrl });
    expect(reset.html).not.toContain("Or paste this link into your browser:");
    expect(reset.html).not.toContain(">" + resetUrl);
    expect(reset.text).toContain(resetUrl);
  });

  it("renderMagicLinkEmail includes CTA and fallback link", () => {
    const url = "https://travis.run/api/auth/magic-link/verify?token=abc";
    const email = renderMagicLinkEmail({
      url,
      expiresMinutes: 10,
      recipientName: "Sam",
    });
    expectValidEmail(email);
    expect(email.html).toContain("Sign in to Travis");
    expect(email.html).toContain(url);
    expect(email.text).toContain(url);
    expect(email.text).toContain("expires in 10 minutes");
  });

  it("renderTripInviteEmail uses Captain language and trip details", () => {
    const email = renderTripInviteEmail({
      inviterName: "Maya",
      tripTitle: "Madrid weekend",
      destination: "Madrid",
      dateRange: "Mar 12 to 15",
      travelerCount: 4,
      joinUrl: "https://travis.run/t/mad-9k4x7p2q",
    });
    expectValidEmail(email);
    expect(email.html).toContain("Captain");
    expect(email.html).toContain("Join the trip");
    expect(email.html).toContain("Madrid weekend");
    expect(email.html).toContain(EMAIL_BRAND.mint);
    expect(email.text).toContain("Captain");
    expect(email.subject).toContain("Maya");
  });

  it("renderBookingConfirmationEmail includes receipt rows", () => {
    const email = renderBookingConfirmationEmail({
      tripTitle: "Lisbon escape",
      itemType: "Stay",
      title: "Hotel da Baixa",
      provider: "Nuitee",
      confirmationCode: "CNF-77821",
      dateLabel: "Apr 2 to Apr 6",
      travelersLabel: "2 adults",
      totalFormatted: "$842.00",
      tripUrl: "https://travis.run/app/trips/lisbon",
    });
    expectValidEmail(email);
    expect(email.html).toContain("CNF-77821");
    expect(email.html).toContain("Open trip");
    expect(email.html).toContain("$842.00");
    expect(email.text).toContain("Confirmation: CNF-77821");
  });

  it("renderTripUpdateEmail supports bullets and CTA", () => {
    const email = renderTripUpdateEmail({
      tripTitle: "Tokyo spring",
      headline: "Vote winner locked in",
      summary: "Your group picked the Haneda morning flight.",
      bullets: ["Flight JL061", "Depart Apr 11 · 10:40"],
      ctaLabel: "See the plan",
      ctaUrl: "https://travis.run/app/trips/tokyo",
    });
    expectValidEmail(email);
    expect(email.html).toContain("Vote winner locked in");
    expect(email.html).toContain("Flight JL061");
    expect(email.html).toContain("See the plan");
    expect(email.text).toContain("• Flight JL061");
  });

  it("escapes unsafe HTML in user-provided fields", () => {
    const evil = `<img src=x onerror=alert(1)> & "quoted"`;
    const invite = renderTripInviteEmail({
      inviterName: evil,
      tripTitle: evil,
      destination: evil,
      joinUrl: "https://travis.run/t/safe",
    });
    expect(invite.html).not.toContain("<img src=x");
    expect(invite.html).toContain(escapeHtml(evil));

    const booking = renderBookingConfirmationEmail({
      tripTitle: evil,
      itemType: "Flight",
      title: evil,
      provider: evil,
      confirmationCode: evil,
      dateLabel: evil,
      travelersLabel: evil,
      totalFormatted: evil,
      tripUrl: "https://travis.run/app/trips/x",
    });
    expect(booking.html).not.toContain("<img src=x");
    expect(booking.html).toContain(escapeHtml(evil));

    const update = renderTripUpdateEmail({
      tripTitle: evil,
      headline: evil,
      summary: evil,
      bullets: [evil],
      ctaLabel: "Open",
      ctaUrl: "https://travis.run/app",
    });
    expect(update.html).not.toContain("<img src=x");
    expect(update.html).toContain(escapeHtml(evil));

    const otp = renderOtpSignInEmail({
      code: "999888",
      expiresMinutes: 5,
      recipientName: evil,
    });
    expect(otp.html).not.toContain("<img src=x");
    expect(otp.html).toContain(escapeHtml(evil));
  });

  it("never includes long em dashes in any template surface", () => {
    const samples: TravisEmailContent[] = [
      renderOtpSignInEmail({ code: "111222", expiresMinutes: 5 }),
      renderMagicLinkEmail({ url: "https://travis.run/x" }),
      renderTripInviteEmail({
        inviterName: "Jon",
        tripTitle: "Berlin",
        destination: "Berlin",
        joinUrl: "https://travis.run/t/x",
      }),
      renderBookingConfirmationEmail({
        tripTitle: "Berlin",
        itemType: "Flight",
        title: "TXL hop",
        confirmationCode: "A1",
        dateLabel: "May 1",
        totalFormatted: "$10",
        tripUrl: "https://travis.run/app",
      }),
      renderTripUpdateEmail({
        tripTitle: "Berlin",
        headline: "Price drop",
        summary: "Stay got cheaper.",
        ctaLabel: "Review",
        ctaUrl: "https://travis.run/app",
      }),
    ];

    for (const sample of samples) {
      const blob = `${sample.subject}\n${sample.html}\n${sample.text}`;
      expect(blob.includes(EM_DASH)).toBe(false);
    }
  });
});
