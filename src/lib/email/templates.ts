/**
 * Travis branded email templates.
 * Warm, friendly, homepage-styled. Zero em dashes. Escape all user values.
 */
import {
  escapeHtml,
  greetingFor,
  type TravisEmailContent,
} from "./brand";
import {
  fallbackLink,
  heading,
  mutedNote,
  paragraph,
  renderCtaButton,
  renderEmailShell,
  renderMintPanel,
} from "./shell";
import { EMAIL_BRAND } from "./brand";

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function formatOtpDisplay(code: string): string {
  const digits = code.replace(/\s+/g, "");
  if (digits.length === 6) {
    return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  }
  return digits;
}

export function renderOtpSignInEmail(input: {
  code: string;
  expiresMinutes: number;
  recipientName?: string;
  /** Absolute 1-click confirm URL (same OTP, signed). */
  confirmUrl?: string;
}): TravisEmailContent {
  const greeting = greetingFor(input.recipientName);
  const displayCode = formatOtpDisplay(input.code);
  const safeCode = escapeHtml(displayCode);
  const expires = Math.max(1, Math.round(input.expiresMinutes));
  const confirmUrl = input.confirmUrl?.trim() || undefined;

  const subject = "Your Travis sign-in code";
  const preheader = confirmUrl
    ? `Confirm & sign in, or use code ${displayCode}. Expires in ${expires} minutes.`
    : `Your code is ${displayCode}. It expires in ${expires} minutes.`;

  const confirmBlock = confirmUrl
    ? [
        paragraph(
          `${escapeHtml(greeting)}, tap once to sign in, or enter the code below.`,
        ),
        renderCtaButton("Confirm & sign in", confirmUrl),
        fallbackLink(confirmUrl, "Or open this confirm link:"),
        paragraph(
          `Prefer typing? Use this 6-digit code on the device where you started:`,
        ),
      ].join("")
    : [
        paragraph(`${escapeHtml(greeting)}, here is your Travis login code.`),
      ].join("");

  const bodyHtml = [
    heading(confirmUrl ? "Sign in to Travis" : "Your sign-in code"),
    confirmBlock,
    renderMintPanel(
      `<p style="margin:0 0 8px 0;font-family:${FONT_STACK};font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${EMAIL_BRAND.muted};">Code</p>
       <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono','Courier New',monospace;font-size:36px;font-weight:800;letter-spacing:0.28em;font-variant-numeric:tabular-nums;color:${EMAIL_BRAND.ink};line-height:1.2;">${safeCode}</p>`,
    ),
    paragraph(
      `It expires in <strong>${expires} minutes</strong>. If you did not ask for this, you can ignore this email.`,
      true,
    ),
  ].join("");

  const textLines = [
    subject,
    "",
    confirmUrl
      ? `${greeting}, tap once to sign in, or enter the code below.`
      : `${greeting}, here is your Travis login code: ${displayCode}`,
  ];
  if (confirmUrl) {
    textLines.push("", `Confirm & sign in: ${confirmUrl}`, "", `Code: ${displayCode}`);
  }
  textLines.push(
    "",
    `It expires in ${expires} minutes.`,
    "If you did not ask for this, you can ignore this email.",
    "",
    "travis.run · hello@travis.run",
  );

  return {
    subject,
    html: renderEmailShell({ preheader, bodyHtml }),
    text: textLines.join("\n"),
  };
}

export function renderMagicLinkEmail(input: {
  url: string;
  expiresMinutes?: number;
  recipientName?: string;
}): TravisEmailContent {
  const greeting = greetingFor(input.recipientName);
  const expires = input.expiresMinutes
    ? Math.max(1, Math.round(input.expiresMinutes))
    : undefined;

  const subject = "Your Travis sign-in link";
  const preheader = "One tap to open Travis. Friendly and secure.";

  const expiryLine = expires
    ? `This link expires in ${expires} minutes.`
    : "This link expires soon.";

  const bodyHtml = [
    heading("Sign in to Travis"),
    paragraph(
      `${escapeHtml(greeting)}, tap the button below to jump back into your trips.`,
    ),
    renderCtaButton("Sign in to Travis", input.url),
    fallbackLink(input.url),
    mutedNote(
      `${escapeHtml(expiryLine)} If you did not ask for this, you can ignore this email.`,
    ),
  ].join("");

  const text = [
    subject,
    "",
    `${greeting}, tap this link to sign in to Travis:`,
    input.url,
    "",
    expiryLine,
    "If you did not ask for this, you can ignore this email.",
    "",
    "travis.run · hello@travis.run",
  ].join("\n");

  return {
    subject,
    html: renderEmailShell({ preheader, bodyHtml }),
    text,
  };
}

/** Password reset uses the same shell language as magic link. */
export function renderPasswordResetEmail(input: {
  url: string;
  recipientName?: string;
}): TravisEmailContent {
  const greeting = greetingFor(input.recipientName);
  const subject = "Reset your Travis password";
  const preheader = "Reset your password and get back to planning.";

  const bodyHtml = [
    heading("Reset your password"),
    paragraph(
      `${escapeHtml(greeting)}, tap below to choose a new password for your Travis account.`,
    ),
    renderCtaButton("Reset password", input.url),
    fallbackLink(input.url),
    mutedNote(
      "If you did not ask for this, you can ignore this email. Your password will stay the same.",
    ),
  ].join("");

  const text = [
    subject,
    "",
    `${greeting}, reset your Travis password here:`,
    input.url,
    "",
    "If you did not ask for this, you can ignore this email. Your password will stay the same.",
    "",
    "travis.run · hello@travis.run",
  ].join("\n");

  return {
    subject,
    html: renderEmailShell({ preheader, bodyHtml }),
    text,
  };
}

export function renderTripInviteEmail(input: {
  inviterName: string;
  tripTitle: string;
  destination: string;
  dateRange?: string;
  travelerCount?: number;
  joinUrl: string;
}): TravisEmailContent {
  const captain = input.inviterName.trim() || "Your Captain";
  const tripTitle = input.tripTitle.trim() || "a trip";
  const destination = input.destination.trim() || "somewhere great";

  const subject = `${captain} invited you to ${tripTitle}`;
  const preheader = `Join ${tripTitle} on Travis. Destination: ${destination}.`;

  const detailRows: Array<[string, string]> = [
    ["Trip", tripTitle],
    ["Destination", destination],
  ];
  if (input.dateRange?.trim()) {
    detailRows.push(["Dates", input.dateRange.trim()]);
  }
  if (input.travelerCount != null && input.travelerCount > 0) {
    const n = input.travelerCount;
    detailRows.push(["Travelers", `${n} ${n === 1 ? "person" : "people"}`]);
  }

  const rowsHtml = detailRows
    .map(
      ([label, value], i) => `<tr>
      <td style="padding:${i === 0 ? "0" : "10px"} 0 0 0;font-family:${FONT_STACK};font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${EMAIL_BRAND.muted};width:38%;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:${i === 0 ? "0" : "10px"} 0 0 0;font-family:${FONT_STACK};font-size:16px;font-weight:600;color:${EMAIL_BRAND.ink};vertical-align:top;">${escapeHtml(value)}</td>
    </tr>`,
    )
    .join("");

  const bodyHtml = [
    heading("You're invited"),
    paragraph(
      `<strong>${escapeHtml(captain)}</strong> (Captain) invited you to join <strong>${escapeHtml(tripTitle)}</strong> on Travis.`,
    ),
    renderMintPanel(
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rowsHtml}</table>`,
    ),
    renderCtaButton("Join the trip", input.joinUrl),
    fallbackLink(input.joinUrl, "Or open this invite link:"),
    mutedNote("Travis keeps everyone on the same plan, votes and all."),
  ].join("");

  const textLines = [
    subject,
    "",
    `${captain} (Captain) invited you to join ${tripTitle} on Travis.`,
    "",
    `Trip: ${tripTitle}`,
    `Destination: ${destination}`,
  ];
  if (input.dateRange?.trim()) textLines.push(`Dates: ${input.dateRange.trim()}`);
  if (input.travelerCount != null && input.travelerCount > 0) {
    const n = input.travelerCount;
    textLines.push(`Travelers: ${n} ${n === 1 ? "person" : "people"}`);
  }
  textLines.push("", `Join the trip: ${input.joinUrl}`, "", "travis.run · hello@travis.run");

  return {
    subject,
    html: renderEmailShell({ preheader, bodyHtml }),
    text: textLines.join("\n"),
  };
}

export function renderBookingConfirmationEmail(input: {
  tripTitle: string;
  itemType: string;
  title: string;
  provider?: string;
  confirmationCode: string;
  dateLabel: string;
  travelersLabel?: string;
  totalFormatted: string;
  tripUrl: string;
}): TravisEmailContent {
  const tripTitle = input.tripTitle.trim() || "your trip";
  const itemType = input.itemType.trim() || "Booking";
  const title = input.title.trim() || "Confirmed booking";

  const subject = `Booking confirmed · ${title}`;
  const preheader = `${itemType} for ${tripTitle} is locked in. Confirmation ${input.confirmationCode}.`;

  const rows: Array<[string, string]> = [
    ["Trip", tripTitle],
    ["Type", itemType],
    ["Details", title],
  ];
  if (input.provider?.trim()) rows.push(["Provider", input.provider.trim()]);
  rows.push(["Confirmation", input.confirmationCode]);
  rows.push(["When", input.dateLabel]);
  if (input.travelersLabel?.trim()) {
    rows.push(["Travelers", input.travelersLabel.trim()]);
  }
  rows.push(["Total", input.totalFormatted]);

  const rowsHtml = rows
    .map(
      ([label, value], i) => `<tr>
      <td style="padding:${i === 0 ? "0" : "10px"} 0 0 0;font-family:${FONT_STACK};font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${EMAIL_BRAND.muted};width:38%;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:${i === 0 ? "0" : "10px"} 0 0 0;font-family:${FONT_STACK};font-size:16px;font-weight:600;color:${EMAIL_BRAND.ink};vertical-align:top;">${escapeHtml(value)}</td>
    </tr>`,
    )
    .join("");

  const bodyHtml = [
    heading("You're booked"),
    paragraph(
      `Nice. Your ${escapeHtml(itemType.toLowerCase())} for <strong>${escapeHtml(tripTitle)}</strong> is confirmed.`,
    ),
    renderMintPanel(
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rowsHtml}</table>`,
    ),
    renderCtaButton("Open trip", input.tripUrl),
    fallbackLink(input.tripUrl, "Or open your trip here:"),
  ].join("");

  const textLines = [
    subject,
    "",
    `Your ${itemType.toLowerCase()} for ${tripTitle} is confirmed.`,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    `Open trip: ${input.tripUrl}`,
    "",
    "travis.run · hello@travis.run",
  ];

  return {
    subject,
    html: renderEmailShell({ preheader, bodyHtml }),
    text: textLines.join("\n"),
  };
}

export function renderTripUpdateEmail(input: {
  tripTitle: string;
  headline: string;
  summary: string;
  bullets?: string[];
  ctaLabel: string;
  ctaUrl: string;
}): TravisEmailContent {
  const tripTitle = input.tripTitle.trim() || "your trip";
  const headline = input.headline.trim() || "Trip update";
  const summary = input.summary.trim() || "Something new happened on your trip.";

  const subject = `${headline} · ${tripTitle}`;
  const preheader = summary;

  const bullets = (input.bullets || []).map((b) => b.trim()).filter(Boolean);
  const bulletsHtml =
    bullets.length > 0
      ? `<ul style="margin:0 0 8px 0;padding:0 0 0 20px;font-family:${FONT_STACK};font-size:15px;line-height:1.55;color:${EMAIL_BRAND.ink};">
          ${bullets
            .map(
              (b) =>
                `<li style="margin:0 0 8px 0;">${escapeHtml(b)}</li>`,
            )
            .join("")}
        </ul>`
      : "";

  const bodyHtml = [
    heading(escapeHtml(headline)),
    paragraph(
      `A friendly update for <strong>${escapeHtml(tripTitle)}</strong>.`,
    ),
    paragraph(escapeHtml(summary)),
    bulletsHtml ? renderMintPanel(bulletsHtml) : "",
    renderCtaButton(input.ctaLabel, input.ctaUrl),
    fallbackLink(input.ctaUrl, "Or open this link:"),
  ].join("");

  const textLines = [
    subject,
    "",
    `A friendly update for ${tripTitle}.`,
    "",
    summary,
  ];
  if (bullets.length) {
    textLines.push("", ...bullets.map((b) => `• ${b}`));
  }
  textLines.push(
    "",
    `${input.ctaLabel}: ${input.ctaUrl}`,
    "",
    "travis.run · hello@travis.run",
  );

  return {
    subject,
    html: renderEmailShell({ preheader, bodyHtml }),
    text: textLines.join("\n"),
  };
}
