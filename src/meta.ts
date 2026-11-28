import type { Station } from "./stations";

export interface Track {
  artist: string;
  title: string;
  album?: string;
  cover?: string;
}

export function trackKey(t: Track): string {
  return `${t.artist}\u0000${t.title}`.toLowerCase();
}

/** "ARTIST - TITLE" or "Artist - Title" → Track. */
export function splitTitle(raw: string): Track | null {
  const text = raw.trim();
  if (!text) return null;
  const i = text.indexOf(" - ");
  if (i < 0) return { artist: "", title: text };
  return { artist: text.slice(0, i).trim(), title: text.slice(i + 3).trim() };
}

/** LuxuriaMusic sends ALL CAPS; make it readable without mangling short words. */
export function softenCaps(s: string): string {
  if (s !== s.toUpperCase() || !/[A-Z]/.test(s)) return s;
  return s
    .toLowerCase()
    .replace(/(^|[\s(\-/"&.])(\p{L})/gu, (_, p, c) => p + c.toUpperCase());
}

async function json<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return (await res.json()) as T;
}

export async function fetchNowPlaying(station: Station, signal: AbortSignal): Promise<Track | null> {
  const m = station.meta;
  switch (m.kind) {
    case "soma": {
      const d = await json<{ songs: { artist: string; title: string; album: string; albumArt?: string }[] }>(
        `https://somafm.com/songs/${m.channel}.json`,
        signal,
      );
      const s = d.songs?.[0];
      if (!s) return null;
      return {
        artist: s.artist,
        title: s.title,
        album: s.album || undefined,
        cover: s.albumArt || undefined,
      };
    }
    case "waveradio": {
      const d = await json<{ status: number; payload: { artist: string; title: string } }>(
        `https://core.waveradio.org/public/current?station=${m.station}`,
        signal,
      );
      if (d.status !== 0) return null;
      return { artist: d.payload.artist, title: d.payload.title };
    }
    case "icecast": {
      const d = await json<{ icestats: { source: { listenurl: string; title?: string; artist?: string } | { listenurl: string; title?: string }[] } }>(
        m.url,
        signal,
      );
      const sources = Array.isArray(d.icestats.source) ? d.icestats.source : [d.icestats.source];
      const src = sources.find((s) => s.listenurl.endsWith(m.mount)) ?? sources[0];
      return src?.title ? splitTitle(src.title) : null;
    }
    case "laut": {
      const d = await json<{ title: string; album?: string; artist?: { name: string } }>(
        `https://api.laut.fm/station/${m.slug}/current_song`,
        signal,
      );
      return d.title ? { artist: d.artist?.name ?? "", title: d.title, album: d.album || undefined } : null;
    }
    case "live365": {
      const d = await json<{ "current-track"?: { title: string; artist: string; art?: string } }>(
        `https://api.live365.com/station/${m.mount}`,
        signal,
      );
      const c = d["current-track"];
      if (!c?.title) return null;
      // Live365 packs "Artist // Album (year)" into artist on some stations.
      const [artist, album] = c.artist.split(" // ");
      const art = c.art && !c.art.includes("default") ? c.art : undefined;
      return { artist: artist.trim(), title: c.title, album: album?.trim(), cover: art };
    }
    case "proxy": {
      const res = await fetch(`/api/np/${m.key}`, { signal, cache: "no-store" });
      if (!res.ok) return null;
      // The feed is HTML-escaped (&quot; &amp;); let the parser decode it, never render it.
      const raw = new DOMParser().parseFromString(await res.text(), "text/html").body.textContent ?? "";
      const t = splitTitle(raw);
      return t && { artist: softenCaps(t.artist), title: softenCaps(t.title) };
    }
  }
}

/** Jingles and station IDs are not songs: don't put them in history or look up covers. */
export function isStationId(t: Track, station: Station): boolean {
  const s = `${t.artist} ${t.title}`.toLowerCase();
  return (
    !t.title ||
    s.includes(station.network.toLowerCase()) ||
    /\b(somafm|jingle|station id|commercial|promo|lounge-radio\.com)\b/.test(s)
  );
}
