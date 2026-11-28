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
  | { kind: "proxy"; key: string };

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

export function pickStream(station: Station, quality: Quality): StreamOption {
  const s = station.streams;
  if (quality === "max" || s.length === 1) return s[0];
  if (quality === "low") return s[s.length - 1];
  return s[Math.floor((s.length - 1) / 2)];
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
    featured: true,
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
  "soma:secretagent",
  "luxuria",
  "soma:illstreet",
  "soma:tikitime",
  "lounge",
  "soma:bossa",
  "soma:groovesalad",
  "soma:groovesalad2",
  "soma:gsclassic",
  "soma:defcon",
  "sovietwave",
];

export function sortFeatured(list: Station[]): Station[] {
  const order = (s: Station) => {
    const i = FEATURED_ORDER.indexOf(s.id);
    return i < 0 ? 1000 : i;
  };
  return [...list].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
}
