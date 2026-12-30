/**
 * Reads links a traveler pastes into the create-trip chat.
 * Page content is untrusted data. Failures are reported honestly.
 */
import { fetchBrowsePage } from "@/lib/browse/fetch-page";
import { extractHtmlTitle, htmlToReadableText } from "@/lib/browse/html-text";
import { assertSafeBrowseUrl } from "@/lib/browse/safe-url";

export type SharedLink = {
  url: string;
  status: "ok" | "locked" | "failed";
  title?: string;
  text?: string;
  usedPassword?: boolean;
};

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";
const MAX_CHARS = 5000;

export function findSharedUrls(texts: string[]): string[] {
  const out: string[] = [];
  for (const t of texts) {
    for (const m of t.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi)) {
      const raw = m[0].replace(/[.,;:!?]+$/, "");
      const url = raw.startsWith("http") ? raw : `https://${raw}`;
      if (!out.includes(url)) out.push(url);
    }
  }
  return out.slice(0, 2);
}

export function findSharedPassword(texts: string[]): string | null {
  for (const t of [...texts].reverse()) {
    const m = t.match(/\b(?:password|passcode|pass|pwd|contrase[ñn]a|clave)\s*(?:is|:|=|-)?\s*["'“]?([^\s"'”,;]+)/i);
    if (m?.[1] && !/^(?:is|protected|for|to)$/i.test(m[1])) return m[1].replace(/[.!?]+$/, "");
  }
  return null;
}

function metaDescription(html: string): string {
  return (
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i)?.[1] ||
    ""
  );
}

function pageText(html: string): string {
  const desc = metaDescription(html);
  const body = htmlToReadableText(html, MAX_CHARS);
  return [desc, body].filter(Boolean).join("\n").slice(0, MAX_CHARS);
}

async function get(url: string, init: RequestInit, deadline: number): Promise<Response> {
  const safe = await assertSafeBrowseUrl(url);
  if (!safe.ok) throw new Error("unsafe");
  const left = deadline - Date.now();
  if (left < 200) throw new Error("timeout");
  return fetch(safe.url, {
    ...init,
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(left),
    headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.8", ...(init.headers || {}) },
  });
}

function cookiesOf(res: Response): string {
  const list = res.headers.getSetCookie?.() || [];
  return list.map((c) => c.split(";")[0]).join("; ");
}

async function follow(url: string, cookie: string, deadline: number) {
  let current = url;
  let jar = cookie;
  for (let i = 0; i < 4; i++) {
    const res = await get(current, { headers: jar ? { Cookie: jar } : {} }, deadline);
    const more = cookiesOf(res);
    if (more) jar = [jar, more].filter(Boolean).join("; ");
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      const next = new URL(loc, current);
      if (next.host !== new URL(current).host) jar = "";
      current = next.toString();
      continue;
    }
    const type = res.headers.get("content-type") || "";
    if (!res.ok || (type && !/html|text\/plain/i.test(type))) throw new Error(`http ${res.status}`);
    const html = (await res.text()).slice(0, 1_500_000);
    return { url: current, html, jar };
  }
  throw new Error("redirects");
}

function passwordForm(html: string): { action: string; field: string; hidden: Record<string, string> } | null {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const inputs = [...m[2]!.matchAll(/<input\b[^>]*>/gi)].map((x) => x[0]);
    const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}=["']([^"']*)["']`, "i"))?.[1] || "";
    const pw = inputs.find((i) => attr(i, "type").toLowerCase() === "password");
    if (!pw) continue;
    // Only simple site-password gates, never account logins.
    if (inputs.some((i) => /^(?:email|text)$/i.test(attr(i, "type")))) return null;
    const hidden: Record<string, string> = {};
    for (const i of inputs) if (attr(i, "type").toLowerCase() === "hidden" && attr(i, "name")) hidden[attr(i, "name")] = attr(i, "value");
    return { action: attr(m[1]!, "action"), field: attr(pw, "name") || "password", hidden };
  }
  return null;
}

export async function readSharedLink(url: string, password: string | null): Promise<SharedLink> {
  const deadline = Date.now() + 6000;
  try {
    const page = await follow(url, "", deadline);
    const form = passwordForm(page.html);
    if (form) {
      const locked: SharedLink = {
        url,
        status: "locked",
        title: extractHtmlTitle(page.html),
        text: metaDescription(page.html) || undefined,
        usedPassword: Boolean(password),
      };
      if (!password) return locked;
      const action = new URL(form.action || page.url, page.url);
      if (action.host !== new URL(page.url).host) return locked;
      const res = await get(
        action.toString(),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Origin: action.origin,
            Referer: page.url,
            ...(page.jar ? { Cookie: page.jar } : {}),
          },
          body: new URLSearchParams({ ...form.hidden, [form.field]: password }).toString(),
        },
        deadline,
      );
      if (res.status >= 400) return locked;
      const jar = [page.jar, cookiesOf(res)].filter(Boolean).join("; ");
      const loc = res.headers.get("location");
      let html: string;
      if (res.status >= 300 && loc) {
        const next = new URL(loc, action);
        if (next.host !== action.host) return locked;
        html = (await follow(next.toString(), jar, deadline)).html;
      } else {
        html = (await res.text()).slice(0, 1_500_000);
        if (passwordForm(html) && jar) html = (await follow(url, jar, deadline)).html;
      }
      if (passwordForm(html)) return locked;
      return { url, status: "ok", title: extractHtmlTitle(html), text: pageText(html), usedPassword: true };
    }
    const text = pageText(page.html);
    if (text.length > 200) return { url, status: "ok", title: extractHtmlTitle(page.html), text };
  } catch {
    /* fall through */
  }
  const fallback = await fetchBrowsePage(url, { deadlineAt: Date.now() + 4000 }).catch(() => null);
  if (fallback?.status === "ok" && (fallback.text || "").length > 200) {
    return { url, status: "ok", title: fallback.title, text: fallback.text!.slice(0, MAX_CHARS) };
  }
  return { url, status: "failed" };
}

export async function resolveSharedLinks(
  messages: Array<{ role: string; content: string }>,
  cached: SharedLink[] = [],
): Promise<SharedLink[]> {
  const texts = messages.filter((m) => m.role === "user").map((m) => m.content);
  const urls = findSharedUrls(texts);
  if (!urls.length) return [];
  const password = findSharedPassword(texts);
  return Promise.all(
    urls.map((url) => {
      const hit = cached.find((c) => c?.url === url);
      if (hit && !(hit.status === "locked" && password && !hit.usedPassword)) return hit;
      return readSharedLink(url, password);
    }),
  );
}
