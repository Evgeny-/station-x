import { effect } from "@preact/signals";
import { status } from "./engine";
import { theme, type Theme } from "./themes";

/*
 * The Station X mark, the Dancing X: two hand-cut strips of paper, one thick and one thin, crossed.
 * Paused: an ink tile with the X in the station's colour, standing still.
 * On air: the tile takes the station's colour, the strips turn ink and accent, and the X dances like
 * a stop-motion paper puppet: leans left, dips, leans right, dips. Its feet stay put.
 */

type Colours = Pick<Theme, "bg" | "ink" | "hot">;

const TILE = "M2 4L61 1L63 61L3 63Z";
/** [lean, dip] per pose, in tile units (the tile is 64 across). */
const POSES: [number, number][] = [
  [-5, 0],
  [0, 3],
  [5, 0],
  [0, 3],
];

type Pt = [number, number];
const r1 = (n: number) => Math.round(n * 10) / 10;

/** A strip of paper from a to b, wa wide at a and wb wide at b; skew cuts the ends at a slant. */
function strip(a: Pt, b: Pt, wa: number, wb: number, skewA: number, skewB: number): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const pts: Pt[] = [
    [a[0] - uy * wa / 2 + ux * skewA, a[1] + ux * wa / 2 + uy * skewA],
    [b[0] - uy * wb / 2 + ux * skewB, b[1] + ux * wb / 2 + uy * skewB],
    [b[0] + uy * wb / 2 - ux * skewB, b[1] - ux * wb / 2 - uy * skewB],
    [a[0] + uy * wa / 2 - ux * skewA, a[1] - ux * wa / 2 - uy * skewA],
  ];
  return "M" + pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join("L") + "Z";
}

/** The mark as an SVG document. `pose` picks the dance step while on air (ignored when paused). */
export function logoSvg(c: Colours, onAir: boolean, pose = 0, tile = TILE): string {
  const [lean, dip] = onAir ? POSES[pose % POSES.length] : [0, 0];
  // lean and dip grow towards the top: the feet stay where they are
  const m = (p: Pt): Pt => {
    const t = (62 - p[1]) / 56;
    return [p[0] + lean * t, p[1] + dip * t];
  };
  const back = strip(m([13, 9]), m([52, 57]), 13, 16, 1.5, -2);
  const front = strip(m([50, 7]), m([12, 56]), 8, 10, -1.5, 2.5);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`,
    `<path d="${tile}" fill="${onAir ? c.bg : c.ink}"/>`,
    `<path d="${back}" fill="${onAir ? c.ink : c.bg}"/>`,
    `<path d="${front}" fill="${onAir ? c.hot : c.bg}"/>`,
    `</svg>`,
  ].join("");
}

/** One dance step per beat at about 104 bpm. A timer, not the beat detector: favicons matter most
 *  when the tab is in the background, where animation frames stop but timers keep running. */
const STEP_MS = 577;

export function startFavicon() {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.type = "image/svg+xml";
  const icon = link;
  let timer = 0;
  effect(() => {
    const c = theme.value;
    const onAir = status.value === "playing";
    clearInterval(timer);
    let pose = 0;
    const draw = () => {
      icon.href = `data:image/svg+xml,${encodeURIComponent(logoSvg(c, onAir, pose))}`;
      pose++;
    };
    draw();
    if (onAir) timer = window.setInterval(draw, STEP_MS);
  });
}
