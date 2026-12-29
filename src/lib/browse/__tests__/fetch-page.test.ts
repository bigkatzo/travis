import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchBrowsePage } from "@/lib/browse/fetch-page";

describe("fetchBrowsePage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports unsafe URLs without fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const page = await fetchBrowsePage("http://127.0.0.1/secret");
    expect(page.status).toBe("unsafe_url");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports blocked HTTP statuses honestly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("nope", {
          status: 403,
          headers: { "content-type": "text/html" },
        }),
      ),
    );
    const page = await fetchBrowsePage("https://example.com/blocked");
    expect(page.status).toBe("blocked");
    expect(page.httpStatus).toBe(403);
  });

  it("extracts readable text from public HTML", async () => {
    const html = `<!doctype html><html><head><title>Eater Madrid</title>
      <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        props: {
          pageProps: {
            hydration: {
              responses: [{}, {}, { data: { node: { mapPoints: [{ name: "DiverXO" }] } } }],
            },
          },
        },
      })}</script>
      </head><body><h1>Best restaurants</h1></body></html>`;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(html, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      ),
    );
    const page = await fetchBrowsePage("https://www.eater.com/maps/best-madrid-restaurants-38");
    expect(page.status).toBe("ok");
    expect(page.text).toMatch(/DiverXO/);
    expect(page.via).toBe("plain_fetch");
  });
});
