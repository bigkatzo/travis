import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { renderTripInviteEmail } from "@/lib/email";
import { sendTravisEmail } from "@/lib/mail";
import { shareUrlForCode } from "@/lib/share-code";
import { SITE_URL } from "@/lib/seo";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  findActorMembership,
  resolveTripActor,
} from "@/lib/trips/membership";
import { isMadridDemoCode } from "@/lib/trips/resolve-share";

const HEADERS = { "Cache-Control": "no-store" };

const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}

export function normalizeInviteEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254) return null;
  if (!EMAIL_RE.test(email)) return null;
  return email;
}

function formatDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
): string | undefined {
  if (!start) return undefined;
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return iso;
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  };
  return end ? `${fmt(start)} to ${fmt(end)}` : fmt(start);
}

/**
 * POST /api/trips/[slug]/invite
 * Captain/member sends a branded Trip Invite email with the /t/<slug> join link.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  if (isMadridDemoCode(slug)) {
    return json(
      { ok: false, demo: true, error: "Demo trips use the local share sheet" },
      400,
    );
  }

  if (!isDatabaseConfigured()) {
    return json(
      { ok: false, configured: false, error: "Database is not configured" },
      503,
    );
  }

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
  } | null;
  if (!body || typeof body !== "object") {
    return json({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const email = normalizeInviteEmail(body.email);
  if (!email) {
    return json({ ok: false, error: "A valid email address is required" }, 400);
  }

  try {
    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, slug);
    if (!trip) return json({ ok: false, error: "Trip not found" }, 404);

    const { actor, rawGuest } = await resolveTripActor(request);
    const member = await findActorMembership(db, trip.id, actor, rawGuest);
    if (!member) {
      return json(
        { ok: false, error: "Trip membership required to send invites" },
        403,
      );
    }

    const origin =
      request.headers.get("origin")?.replace(/\/$/, "") ||
      process.env.BETTER_AUTH_URL?.replace(/\/$/, "") ||
      SITE_URL;
    const joinUrl = shareUrlForCode(trip.slug, origin);
    const inviterName =
      member.displayName?.trim() ||
      (actor?.kind === "user" ? actor.displayName : "") ||
      "Your Captain";

    const content = renderTripInviteEmail({
      inviterName,
      tripTitle: trip.title,
      destination: trip.destination || "somewhere great",
      dateRange: formatDateRange(trip.startDate, trip.endDate),
      travelerCount: undefined,
      joinUrl,
    });

    await sendTravisEmail({
      to: email,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });

    return json({
      ok: true,
      email,
      joinUrl,
      from: "Travis <hello@travis.run>",
    });
  } catch (error) {
    console.error("[travis/trips/invite]", error);
    const message =
      error instanceof Error ? error.message : "Failed to send invite";
    const status = /RESEND_API_KEY/i.test(message) ? 503 : 500;
    return json({ ok: false, error: message }, status);
  }
}
