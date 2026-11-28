import { effect } from "@preact/signals";
import { status } from "./engine";
import { theme, type Theme } from "./themes";

/*
 * The Station X mark: two crossed strips of cut paper on a tile; X marks the spot.
 * On air: the tile takes the station's colour, one strip ink and one accent, and a beacon blinks
 * where they cross. Otherwise the tile turns to ink, the cross to the station's colour, no beacon.
 */

type Colours = Pick<Theme, "bg" | "ink" | "hot">;

export function logoSvg(c: Colours, onAir: boolean, beacon: boolean): string {
  const tile = onAir ? c.bg : c.ink;
  const back = onAir ? c.ink : c.bg;
  const front = onAir ? c.hot : c.bg;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`,
    `<path d="M2 4L61 1L63 61L3 63Z" fill="${tile}"/>`,
    `<path d="M9 19L19 12L55 49L45 57Z" fill="${back}"/>`,
    `<path d="M45 12L55 19L19 57L9 49Z" fill="${front}"/>`,
    onAir ? `<circle cx="32" cy="34.5" r="9.5" fill="${tile}"/>` : "",
    beacon ? `<circle cx="32" cy="34.5" r="5.5" fill="${c.hot}"/>` : "",
    `</svg>`,
  ].join("");
}

const BLINK_MS = 650;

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
    let lit = true;
    const draw = () => {
      icon.href = `data:image/svg+xml,${encodeURIComponent(logoSvg(c, onAir, onAir && lit))}`;
      lit = !lit;
    };
    draw();
    if (onAir) timer = window.setInterval(draw, BLINK_MS);
  });
}
