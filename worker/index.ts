import { NOW_PLAYING_SOURCES } from "./sources";

interface Env {
  ASSETS: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/api\/np\/([a-z0-9-]+)$/);
    if (!match) return env.ASSETS.fetch(request);

    const upstream = NOW_PLAYING_SOURCES[match[1]];
    if (!upstream) return new Response("unknown source", { status: 404 });

    const res = await fetch(upstream, { cf: { cacheTtl: 10, cacheEverything: true } });
    if (!res.ok) return new Response("upstream error", { status: 502 });
    const text = (await res.text()).slice(0, 2000);
    return new Response(text, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=10",
        "access-control-allow-origin": "*",
      },
    });
  },
};
