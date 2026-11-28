export type Codec = "mp3" | "aac" | "aacp" | "ogg";

export interface StreamOption {
  /** Direct stream URL, or a .pls playlist that resolves to mirrors. */
  url: string;
  codec: Codec;
  kbps: number;
}

export type MetaSource =
  | { kind: "soma"; channel: string }
  | { kind: "waveradio"; station: string }
  | { kind: "icecast"; url: string; mount: string }
  | { kind: "proxy"; key: string }
  | { kind: "laut"; slug: string }
  | { kind: "live365"; mount: string };

export interface Station {
  id: string;
  name: string;
  network: string;
  description: string;
  genre: string;
  image?: string;
  homepage: string;
  /** Best first. */
  streams: StreamOption[];
  meta: MetaSource;
  /** Drawn instead of artwork for stations that publish no logo. */
  mark?: { text: string; shape: "circle" | "tri" | "star" };
  /** Shown in the main list; the rest sit under "More". */
  featured: boolean;
  listeners?: number;
  lastPlaying?: string;
}

export type Quality = "max" | "mid" | "low";

export const QUALITY_LABEL: Record<Quality, string> = {
  max: "Max",
  mid: "Medium",
  low: "Low",
};

/** The stream a quality level plays: never a heavier or same-size-but-worse one than needed. */
export function pickStream(station: Station, quality: Quality): StreamOption {
  const options = qualityOptions(station);
  const exact = options.find((o) => o.quality === quality);
  if (exact) return exact.stream;
  return quality === "low" ? options[options.length - 1].stream : options[0].stream;
}

function rawPick(station: Station, quality: Quality): StreamOption {
  const s = station.streams;
  if (quality === "max" || s.length === 1) return s[0];
  if (quality === "low") return s[s.length - 1];
  return s[Math.floor((s.length - 1) / 2)];
}

/**
 * The quality levels that lead to genuinely lighter streams, e.g. Lounge Radio has Max and Low only.
 * One entry means there is nothing to choose.
 */
export function qualityOptions(station: Station): { quality: Quality; stream: StreamOption }[] {
  const out: { quality: Quality; stream: StreamOption }[] = [];
  for (const q of ["max", "mid", "low"] as Quality[]) {
    const stream = rawPick(station, q);
    // A step down only counts if it saves data: 64 AAC+ → 64 MP3 is a worse stream, not a lighter one.
    const last = out.at(-1);
    if (!last || stream.kbps < last.stream.kbps) out.push({ quality: q, stream });
  }
  return out;
}

export function streamLabel(s: StreamOption): string {
  const codec = s.codec === "aacp" ? "AAC+" : s.codec.toUpperCase();
  return `${s.kbps} ${codec}`;
}

const FEATURED_SOMA = [
  "secretagent",
  "illstreet",
  "tikitime",
  "bossa",
  "groovesalad",
  "groovesalad2",
  "gsclassic",
  "defcon",
];

/** Logos kept in public/logos: the stations' own, so they load without hotlinking (Sovietwave's square
 * version is composed from its official wordmark). */
const logo = (file: string) => `${import.meta.env.BASE_URL}logos/${file}`;

export const STATIC_STATIONS: Station[] = [
  {
    id: "luxuria",
    name: "LuxuriaMusic",
    network: "LuxuriaMusic",
    description: "Cool, eclectic, fun. Exotica, lounge, crime jazz and bachelor-pad pop.",
    genre: "exotica · lounge",
    homepage: "https://luxuriamusic.com/",
    streams: [
      { url: "https://cc181.cir.st/LUXOTRON", codec: "aacp", kbps: 64 },
      { url: "https://cc181.cir.st/LUXOMP3", codec: "mp3", kbps: 64 },
    ],
    meta: { kind: "proxy", key: "luxuria" },
    image: logo("luxuria.png"),
    featured: true,
  },
  {
    id: "lounge",
    name: "Lounge Radio",
    network: "lounge-radio.com",
    description: "This is how we lounge in Switzerland. Downtempo, chillout, easy listening.",
    genre: "lounge · downtempo",
    homepage: "https://lounge-radio.com/",
    streams: [
      { url: "https://de1.streamhosting.ch/lounge128.mp3", codec: "mp3", kbps: 128 },
      { url: "https://de1.streamhosting.ch/lounge64.aac", codec: "aacp", kbps: 64 },
    ],
    meta: {
      kind: "icecast",
      url: "https://de1.streamhosting.ch/status-json.xsl",
      mount: "/lounge128.mp3",
    },
    image: logo("lounge-radio.png"),
    featured: true,
  },
  {
    id: "sovietwave",
    name: "Sovietwave",
    network: "waveradio.org",
    description: "Music that dreams of the past.",
    genre: "sovietwave · synth",
    homepage: "https://sovietwave.su/",
    streams: [
      { url: "https://station.waveradio.org/soviet", codec: "aac", kbps: 128 },
      { url: "https://station.waveradio.org/soviet.mp3", codec: "mp3", kbps: 128 },
    ],
    meta: { kind: "waveradio", station: "soviet" },
    image: logo("sovietwave.svg"),
    featured: true,
  },
  {
    id: "live365:a70080",
    name: "Interstellar Espionage",
    network: "Live365",
    description: "Spy themes, library music, surf and Italian soundtracks.",
    genre: "spy · surf · exotica",
    image: "https://media.live365.com/download/328125dd-1f20-4abf-99bf-c4a9261009f4.png",
    homepage: "https://interstellarespionage.com/",
    streams: [{ url: "https://streaming.live365.com/a70080", codec: "mp3", kbps: 128 }],
    meta: { kind: "live365", mount: "a70080" },
    featured: true,
  },
  {
    id: "laut:cinemaitaliano",
    name: "Cinemaitaliano",
    network: "laut.fm",
    description: "Italian film music of the 1960s and 70s.",
    genre: "italian soundtracks",
    image: "https://assets.laut.fm/bc3e6082f86562370a9670fd7e96963e?t=_640x640",
    homepage: "https://laut.fm/cinemaitaliano",
    streams: [{ url: "https://cinemaitaliano.stream.laut.fm/cinemaitaliano", codec: "mp3", kbps: 128 }],
    meta: { kind: "laut", slug: "cinemaitaliano" },
    featured: true,
  },
  {
    id: "live365:a25017",
    name: "WJST Jet Set Radio",
    network: "Live365",
    description: "1960s in-flight tapes: exotica, lounge, orchestral pop and bossa nova.",
    genre: "jet set · lounge",
    image: "https://media.live365.com/download/6b35136b-a849-4948-8233-35fb3baf82e5.png",
    homepage: "https://wjstjetset.wixsite.com/mysite-1",
    streams: [{ url: "https://streaming.live365.com/a25017", codec: "mp3", kbps: 320 }, { url: "https://streaming.live365.com/a25017_2", codec: "aacp", kbps: 320 }],
    meta: { kind: "live365", mount: "a25017" },
    featured: true,
  },
  {
    id: "laut:soft-lounge-cinema",
    name: "Soft Lounge Cinema",
    network: "laut.fm",
    description: "French and Italian soundtrack medleys, cool jazz.",
    genre: "euro soundtracks",
    image: "https://assets.laut.fm/bf340417915e8c2b40e5eeccc1969e53?t=_640x640",
    homepage: "https://laut.fm/soft-lounge-cinema",
    streams: [{ url: "https://soft-lounge-cinema.stream.laut.fm/soft-lounge-cinema", codec: "mp3", kbps: 128 }],
    meta: { kind: "laut", slug: "soft-lounge-cinema" },
    featured: true,
  },
  {
    id: "laut:007",
    name: "007",
    network: "laut.fm",
    description: "Every Bond song from fifty years of films.",
    genre: "bond songs",
    image: "https://assets.laut.fm/fa98a80cbcc832e556952efc02f1186b?t=_640x640",
    homepage: "https://laut.fm/007",
    streams: [{ url: "https://007.stream.laut.fm/007", codec: "mp3", kbps: 128 }],
    meta: { kind: "laut", slug: "007" },
    featured: false,
  },
  {
    id: "laut:exotica",
    name: "Exotica",
    network: "laut.fm",
    description: "Exotica music only.",
    genre: "exotica",
    image: "https://assets.laut.fm/75f65d74e4303b37002e325891cb2aa6?t=_640x640",
    homepage: "https://laut.fm/exotica",
    streams: [{ url: "https://exotica.stream.laut.fm/exotica", codec: "mp3", kbps: 128 }],
    meta: { kind: "laut", slug: "exotica" },
    featured: false,
  },
  {
    id: "laut:cocktailradio",
    name: "Cocktail Radio",
    network: "laut.fm",
    description: "Easy listening, bar music, library and film music.",
    genre: "easy listening · bossa",
    image: "https://assets.laut.fm/5da86ef58888dcdcd8aafabcdcf58d2a?t=_640x640",
    homepage: "https://laut.fm/cocktailradio",
    streams: [{ url: "https://cocktailradio.stream.laut.fm/cocktailradio", codec: "mp3", kbps: 128 }],
    meta: { kind: "laut", slug: "cocktailradio" },
    featured: false,
  },
  {
    id: "laut:surf",
    name: "Surf",
    network: "laut.fm",
    description: "Good old 60s surf sound around the clock.",
    genre: "surf · spy guitar",
    image: "https://assets.laut.fm/41883e1f6658a6d733246946282ba6b2?t=_640x640",
    homepage: "https://laut.fm/surf",
    streams: [{ url: "https://surf.stream.laut.fm/surf", codec: "mp3", kbps: 128 }],
    meta: { kind: "laut", slug: "surf" },
    featured: false,
  },
  {
    id: "live365:a52179",
    name: "Hawaiian Hi-Fi",
    network: "Live365",
    description: "Vintage vinyl Hawaiian, exotica and easy-listening rarities.",
    genre: "hawaiian · exotica",
    image: "https://media.live365.com/download/2e563aff-3fea-43f9-86d2-4a8e1e67a5ec.jpg",
    homepage: "https://www.facebook.com/HawaiianLeisureHour",
    streams: [{ url: "https://streaming.live365.com/a52179", codec: "mp3", kbps: 128 }, { url: "https://streaming.live365.com/a52179_2", codec: "aacp", kbps: 64 }],
    meta: { kind: "live365", mount: "a52179" },
    featured: false,
  },
  {
    id: "cinemix",
    name: "Cinemix",
    network: "Cinemix",
    description: "Film scores, old and new.",
    genre: "film scores",
    homepage: "https://kathy.torontocast.com:1825/",
    streams: [{ url: "https://kathy.torontocast.com:1825/stream", codec: "mp3", kbps: 128 }],
    meta: { kind: "icecast", url: "https://kathy.torontocast.com:1825/status-json.xsl", mount: "/stream" },
    mark: { text: "CM", shape: "circle" },
    featured: false,
  },
];

interface SomaPlaylist {
  url: string;
  format: string;
  quality: string;
}
interface SomaChannel {
  id: string;
  title: string;
  description: string;
  genre: string;
  image: string;
  largeimage?: string;
  xlimage?: string;
  listeners: string;
  lastPlaying?: string;
  playlists: SomaPlaylist[];
}

function somaStreams(ch: SomaChannel): StreamOption[] {
  const out: StreamOption[] = [];
  for (const p of ch.playlists) {
    // Prefer the bitrate in the playlist name, e.g. groovesalad256.pls.
    const m = p.url.match(/(\d+)\.pls$/);
    const named = m ? Number(m[1].slice(-3)) : NaN;
    let kbps: number;
    if (p.format === "mp3") kbps = named === 256 ? 256 : 128;
    else if (p.format === "aac") kbps = 128;
    else kbps = p.quality === "low" ? 32 : 64;
    const codec: Codec = p.format === "mp3" ? "mp3" : p.format === "aac" ? "aac" : "aacp";
    out.push({ url: p.url.replace("http://", "https://"), codec, kbps });
  }
  return out.sort((a, b) => score(b) - score(a));
}

/** Rough perceived quality: HE-AAC at 64 is about MP3 at 128. */
function score(s: StreamOption) {
  return s.kbps * (s.codec === "aacp" ? 2 : s.codec === "aac" ? 1.4 : 1);
}

export async function loadSoma(): Promise<Station[]> {
  const res = await fetch("https://somafm.com/channels.json");
  if (!res.ok) throw new Error(`SomaFM ${res.status}`);
  const data = (await res.json()) as { channels: SomaChannel[] };
  return data.channels.map((ch) => ({
    id: `soma:${ch.id}`,
    name: ch.title,
    network: "SomaFM",
    description: ch.description,
    genre: ch.genre.replace(/\|/g, " · "),
    image: ch.xlimage || ch.largeimage || ch.image,
    homepage: `https://somafm.com/${ch.id}/`,
    streams: somaStreams(ch),
    meta: { kind: "soma", channel: ch.id },
    featured: FEATURED_SOMA.includes(ch.id),
    listeners: Number(ch.listeners) || undefined,
    lastPlaying: ch.lastPlaying,
  }));
}

const FEATURED_ORDER = [
  // The stations from the original brief, in the order asked for on 28 Nov 2026…
  "soma:secretagent",
  "lounge",
  "soma:groovesalad",
  "soma:defcon",
  "soma:bossa",
  "luxuria",
  "soma:tikitime",
  "soma:groovesalad2",
  "soma:gsclassic",
  "sovietwave",
  "soma:illstreet",
  // …then the spy-jazz finds.
  "live365:a70080",
  "laut:cinemaitaliano",
  "live365:a25017",
  "laut:soft-lounge-cinema",
];

export function sortFeatured(list: Station[]): Station[] {
  const order = (s: Station) => {
    const i = FEATURED_ORDER.indexOf(s.id);
    return i < 0 ? 1000 : i;
  };
  return [...list].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
}
