import { computed } from "@preact/signals";
import { station } from "./engine";

/*
 * Every station gets its own sheet of paper: a block colour, an ink, an accent and a pattern that
 * the backdrop shader draws in tones of the block colour (see ui/backdrop.tsx).
 * Light sheets use black ink; dark sheets swap to cream ink. `paper` is the second sheet (the station
 * list, and text set on ink): a pale tint of the block colour on light sheets, a deeper shade on dark ones.
 * Each pair was checked for at least 4.5:1 contrast between ink and block colour.
 */

export const PATTERNS = [
  "charade",
  "rings",
  "strips",
  "halftone",
  "sunset",
  "zigzag",
  "vertigo",
  // drawn for one station each, after its artwork
  "noir",
  "bossa",
  "tiki",
] as const;
export type Pattern = (typeof PATTERNS)[number];

export interface Theme {
  /** The block's colour. */
  bg: string;
  /** Text and the black-paper shapes on the block. */
  ink: string;
  /** The list's sheet, and text set on ink (the chip, the save button). Derived from bg. */
  paper: string;
  /** Accent: the lost-signal strip, the on-air row in the list. */
  hot: string;
  pattern: Pattern;
  /** 0..1, varies the pattern between stations that share one. */
  seed: number;
}

const BLACK = "#1a1819";
const CREAM = "#f1eadb";

function mix(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, "0"))
    .join("")}`;
}

function luminance(hex: string): number {
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5);
}

type Sheet = Omit<Theme, "seed">;

const sheet = (bg: string, hot: string, pattern: Pattern, ink = BLACK): Sheet => ({
  bg,
  hot,
  pattern,
  ink,
  paper: luminance(bg) > 0.18 ? mix(bg, "#ffffff", 0.42) : mix(bg, "#000000", 0.32),
});

/** The Charade poster itself: what the page looks like before anything is tuned in. */
const HOME = sheet("#eda706", "#dd4224", "charade");

const THEMES: Record<string, Sheet> = {
  // Secret Agent's artwork: red duotone stills, dark red spots, orange titles
  "soma:secretagent": sheet("#3d0d11", "#f39c1e", "noir", "#f3e3cf"),
  // the orange egg chair in Lounge Radio's logo
  lounge: sheet("#ef8a3a", "#1d5e6e", "rings"),
  "soma:groovesalad": sheet("#8db43c", "#c8402a", "strips"),
  "soma:defcon": sheet("#15191d", "#3ccf6e", "halftone", CREAM),
  // the cream sleeve with overprinted orange, blue, magenta and green letters
  "soma:bossa": sheet("#efe2bc", "#c8105c", "bossa"),
  // pink go-go op-art; LuxuriaMusic's own site is red paisley on black
  luxuria: sheet("#f27aa0", "#a8112c", "zigzag"),
  // white carved tiki letters on red, drawn in dark maroon
  "soma:tikitime": sheet("#ee4f30", "#1f5c4a", "tiki", "#2b100d"),
  "soma:groovesalad2": sheet("#a9c45a", "#2f6b55", "halftone"),
  "soma:gsclassic": sheet("#6f9446", "#b8402a", "rings"),
  // the sunset from Sovietwave's own icon
  sovietwave: sheet("#2a1747", "#ff4f7b", "sunset", "#f6e7f0"),
  "soma:illstreet": sheet("#9cc3d5", "#c8402a", "strips"),
  "live365:a70080": sheet("#17223f", "#e8b93c", "rings", CREAM),
  "laut:cinemaitaliano": sheet("#9fd3bf", "#c8102e", "vertigo"),
  // Pan Am blue
  "live365:a25017": sheet("#2a63a6", "#f2b134", "zigzag", CREAM),
  "laut:soft-lounge-cinema": sheet("#d99a94", "#5b2f5f", "vertigo"),
  // the gun barrel
  "laut:007": sheet("#101011", "#c9a227", "rings", CREAM),
  "laut:exotica": sheet("#2f7f6f", "#f2b134", "sunset", CREAM),
  "laut:surf": sheet("#6cc1d9", "#1d3b5f", "charade"),
  cinemix: sheet("#c63d2f", "#f2b134", "vertigo", CREAM),
};

/** For the long tail under "more": picked by station id, so a station keeps its colours. */
const SPARE: Sheet[] = [
  sheet("#e2654a", "#1d4e5f", "rings"),
  sheet("#7fb2c9", "#c8402a", "zigzag"),
  sheet("#c99ad6", "#3c2a6b", "halftone"),
  sheet("#3f6e8c", "#f2b134", "charade", CREAM),
  sheet("#e7a1a0", "#7a2236", "vertigo"),
  sheet("#93c47d", "#b8402a", "strips"),
  sheet("#24324a", "#e8b93c", "sunset", CREAM),
  sheet("#f0a85e", "#2f5f73", "rings"),
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function themeFor(id: string | undefined): Theme {
  if (!id) return { ...HOME, seed: 0.37 };
  const h = hash(id);
  const base = THEMES[id] ?? SPARE[h % SPARE.length];
  return { ...base, seed: (h % 1000) / 1000 };
}

export const theme = computed(() => themeFor(station.value?.id));
