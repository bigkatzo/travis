/**
 * Turn public HTML into readable text + structured venue hints.
 * Output is untrusted data for downstream extractors only.
 */

const MAX_TEXT_CHARS = 60_000;

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : "";
    });
}

/** Pull venue-like names from Eater / Infatuation-style __NEXT_DATA__ blobs. */
export function extractNamesFromNextData(html: string): string[] {
  const match = html.match(
    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match?.[1]) return [];

  try {
    const data = JSON.parse(match[1]) as unknown;
    const names: string[] = [];
    const seen = new Set<string>();

    const push = (name: unknown) => {
      if (typeof name !== "string") return;
      const cleaned = name.trim();
      if (cleaned.length < 2 || cleaned.length > 80) return;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) return;
      if (
        /^(eater|cookie|privacy|subscribe|facebook|twitter|instagram|youtube|coverage|authors?|best |the \d+|updated|dining out)$/i.test(
          cleaned,
        )
      ) {
        return;
      }
      seen.add(key);
      names.push(cleaned);
    };

    const walk = (node: unknown, path: string): void => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const child of node) walk(child, path);
        return;
      }
      const obj = node as Record<string, unknown>;
      const pathHint = path.toLowerCase();
      if (
        pathHint.includes("mappoint") ||
        pathHint.includes("venue") ||
        pathHint.includes("restaurant") ||
        pathHint.includes("place") ||
        pathHint.includes("card")
      ) {
        push(obj.name);
        push(obj.title);
        push(obj.hed);
      }
      if (obj.venue && typeof obj.venue === "object") {
        push((obj.venue as Record<string, unknown>).name);
      }
      for (const [key, value] of Object.entries(obj)) {
        walk(value, `${path}.${key}`);
      }
    };

    walk(data, "root");
    return names.slice(0, 80);
  } catch {
    return [];
  }
}

/** Strip tags/scripts and collapse whitespace into a readable excerpt. */
export function htmlToReadableText(html: string, maxChars = MAX_TEXT_CHARS): string {
  let text = String(html || "");
  text = text.replace(/<script[\s\S]*?<\/script>/gi, " ");
  text = text.replace(/<style[\s\S]*?<\/style>/gi, " ");
  text = text.replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/<\/(p|div|h[1-6]|li|tr|br|section|article)>/gi, "\n");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<[^>]+>/g, " ");
  text = decodeEntities(text);
  text = text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  if (text.length > maxChars) text = text.slice(0, maxChars);
  return text.trim();
}

export function extractHtmlTitle(html: string): string | undefined {
  const match = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match?.[1]) return undefined;
  const title = decodeEntities(match[1].replace(/\s+/g, " ").trim());
  return title || undefined;
}

/**
 * Heuristic place-name harvest from readable text / JSON names.
 * Conservative: Title Case-ish tokens, skip nav chrome.
 */
export function heuristicPlaceNames(input: {
  text?: string;
  nextDataNames?: string[];
  limit?: number;
}): string[] {
  const limit = input.limit ?? 40;
  const seen = new Set<string>();
  const out: string[] = [];

  const push = (raw: string) => {
    const name = raw.replace(/\s+/g, " ").trim();
    if (name.length < 2 || name.length > 70) return;
    if (/https?:\/\//i.test(name)) return;
    if (
      /^(home|menu|search|login|sign up|subscribe|cookie|privacy|terms|share|follow|read more|external link|all coverage)$/i.test(
        name,
      )
    ) {
      return;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(name);
  };

  for (const name of input.nextDataNames || []) push(name);

  const text = input.text || "";
  const lines = text.split("\n").slice(0, 400);
  for (const line of lines) {
    const cleaned = line.replace(/^[-*•]\s+/, "").trim();
    if (
      /^[A-ZÁÉÍÓÚÑÜ][\wÀ-ÿ'&.\-]*(?:\s+(?:&|and|de|del|la|el|los|las|da|do|di|le|les|the)?\s*[A-ZÁÉÍÓÚÑÜ0-9][\wÀ-ÿ'&.\-]*){0,5}$/u.test(
        cleaned,
      )
    ) {
      push(cleaned);
    }
    if (out.length >= limit) break;
  }

  return out.slice(0, limit);
}
