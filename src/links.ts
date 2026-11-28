import type { Track } from "./meta";

export interface OutLink {
  label: string;
  href: string;
}

export function searchLinks(t: Track): OutLink[] {
  const q = encodeURIComponent([t.artist, t.title].filter(Boolean).join(" "));
  return [
    { label: "YouTube", href: `https://www.youtube.com/results?search_query=${q}` },
    { label: "YouTube Music", href: `https://music.youtube.com/search?q=${q}` },
    { label: "Spotify", href: `https://open.spotify.com/search/${q}` },
    { label: "Discogs", href: `https://www.discogs.com/search/?q=${q}&type=all` },
  ];
}
