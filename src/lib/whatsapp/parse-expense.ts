/**
 * Parse casual Tab expense utterances from WhatsApp text.
 * Examples: "paid 120 dinner", "I paid $45.50 for taxis", "spent 80 on drinks"
 * Zero long em dashes.
 */

export type ParsedWhatsAppExpense = {
  /** Integer minor units (cents). */
  amountCents: number;
  /** ISO 4217 when detectable; else null (caller uses trip currency). */
  currency: string | null;
  /** Short note / merchant (dinner, taxis, …). */
  note: string;
  /** Raw matched amount token for logging. */
  rawAmount: string;
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
};

const CURRENCY_CODES = new Set([
  "USD",
  "EUR",
  "GBP",
  "ILS",
  "MXN",
  "BRL",
  "ARS",
  "CAD",
  "AUD",
  "CHF",
  "JPY",
]);

/**
 * Convert a decimal money string to integer cents.
 * "120" → 12000, "45.5" → 4550, "45.50" → 4550.
 * JPY-style whole units still use ×100 when currency is unknown (trip settles).
 */
export function moneyStringToCents(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const dollars = Number(whole);
  if (!Number.isFinite(dollars)) return null;
  const cents =
    frac.length === 0
      ? 0
      : frac.length === 1
        ? Number(frac) * 10
        : Number(frac.padEnd(2, "0").slice(0, 2));
  if (!Number.isInteger(cents) || cents < 0 || cents > 99) return null;
  return dollars * 100 + cents;
}

/**
 * Parse expense intent from a WhatsApp message body.
 * Returns null when the text is not a clear paid/spent expense.
 */
export function parseWhatsAppExpense(
  text: string,
): ParsedWhatsAppExpense | null {
  const raw = String(text || "").trim();
  if (!raw) return null;

  // paid 120 dinner | I paid $45.50 for taxis | spent 80 on drinks | ₪90 parking
  const patterns: RegExp[] = [
    /(?:^|\b)(?:i\s+)?(?:paid|spent|pay|expense|logged)\s+(?:about\s+)?([€£¥$₪]?\s*\d[\d,]*(?:\.\d{1,2})?\s*(?:usd|eur|gbp|ils|mxn|brl|ars|cad|aud)?)\s*(?:(?:for|on|at)\s+)?(.+)?$/i,
    /(?:^|\b)(?:add|log)\s+(?:an?\s+)?(?:expense\s+)?([€£¥$₪]?\s*\d[\d,]*(?:\.\d{1,2})?\s*(?:usd|eur|gbp|ils|mxn|brl|ars|cad|aud)?)\s*(?:(?:for|on|at)\s+)?(.+)?$/i,
  ];

  for (const re of patterns) {
    const m = raw.match(re);
    if (!m) continue;
    const amountToken = (m[1] || "").trim();
    const noteRaw = (m[2] || "").trim().replace(/[.!?]+$/, "");
    const parsed = parseAmountToken(amountToken);
    if (!parsed || parsed.amountCents <= 0) continue;
    const note = (noteRaw || "expense").slice(0, 120);
    return {
      amountCents: parsed.amountCents,
      currency: parsed.currency,
      note,
      rawAmount: amountToken,
    };
  }

  return null;
}

function parseAmountToken(
  token: string,
): { amountCents: number; currency: string | null } | null {
  let currency: string | null = null;
  let rest = token.trim();

  const symbol = rest[0];
  if (symbol && CURRENCY_SYMBOLS[symbol]) {
    currency = CURRENCY_SYMBOLS[symbol]!;
    rest = rest.slice(1).trim();
  }
  // Shekel symbol sometimes arrives as multi-byte; also accept ILS prefix/suffix.
  if (/^₪/.test(rest)) {
    currency = "ILS";
    rest = rest.replace(/^₪\s*/, "");
  }

  const codeMatch = rest.match(/^([\d,.]+)\s*([A-Za-z]{3})$/);
  if (codeMatch) {
    const code = codeMatch[2]!.toUpperCase();
    if (CURRENCY_CODES.has(code)) currency = code;
    rest = codeMatch[1]!;
  } else {
    const leadingCode = rest.match(/^([A-Za-z]{3})\s*([\d,.]+)$/);
    if (leadingCode) {
      const code = leadingCode[1]!.toUpperCase();
      if (CURRENCY_CODES.has(code)) currency = code;
      rest = leadingCode[2]!;
    }
  }

  const cents = moneyStringToCents(rest.replace(/[^\d.]/g, ""));
  if (cents === null || cents <= 0) return null;
  return { amountCents: cents, currency };
}

/**
 * Split amountCents equally across memberIds (cent-exact remainder to first seats).
 */
export function equalSplitCents(
  amountCents: number,
  memberIds: string[],
): Array<{ memberId: string; amountCents: number }> {
  if (!memberIds.length) return [];
  const target = Math.abs(amountCents);
  const n = memberIds.length;
  const base = Math.floor(target / n);
  let rem = target - base * n;
  return memberIds.map((memberId) => {
    const extra = rem > 0 ? 1 : 0;
    if (rem > 0) rem -= 1;
    return { memberId, amountCents: base + extra };
  });
}
