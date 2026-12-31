import { readFile } from "node:fs/promises";
import path from "node:path";

const FILES = {
  "mapbox-gl.js": "application/javascript; charset=utf-8",
  "mapbox-gl.css": "text/css; charset=utf-8",
} as const;
const cache = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (file !== "mapbox-gl.js" && file !== "mapbox-gl.css") {
    return new Response("Not found", { status: 404 });
  }
  let data = cache.get(file);
  if (!data) {
    data = readFile(path.join(process.cwd(), "node_modules", "mapbox-gl", "dist", file))
      .then((buf) => new Uint8Array(buf));
    cache.set(file, data);
    data.catch(() => cache.delete(file));
  }
  try {
    return new Response(await data, {
      headers: {
        "Content-Type": FILES[file],
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      },
    });
  } catch {
    return new Response("Map library unavailable", { status: 503 });
  }
}
