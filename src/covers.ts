import { trackKey, type Track } from "./meta";
import { load, save } from "./persist";

const CACHE_KEY = "radio.covers.v1";
const MAX = 400;
const cache: Record<string, string | null> = load(CACHE_KEY, {});

function clean(s: string): string {
  return s
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Free, keyless and CORS-open; returns null when there is no confident match. */
export async function findCover(t: Track): Promise<string | null> {
  if (t.cover) return t.cover;
  if (!t.artist || !t.title) return null;
  const key = trackKey(t);
  if (key in cache) return cache[key];

  const term = `${clean(t.artist)} ${clean(t.title)}`;
  let url: string | null = null;
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?media=music&entity=song&limit=5&term=${encodeURIComponent(term)}`,
    );
    if (!res.ok) return null; // rate limited: try again next time
    const data = (await res.json()) as {
      results: { artistName: string; trackName: string; artworkUrl100?: string }[];
    };
    const artist = clean(t.artist).toLowerCase();
    const hit =
      data.results.find((r) => r.artistName.toLowerCase().includes(artist.split(/[,&]/)[0].trim())) ??
      null;
    url = hit?.artworkUrl100?.replace("100x100bb", "600x600bb") ?? null;
  } catch {
    return null;
  }

  cache[key] = url;
  const keys = Object.keys(cache);
  if (keys.length > MAX) for (const k of keys.slice(0, keys.length - MAX)) delete cache[k];
  save(CACHE_KEY, cache);
  return url;
}
