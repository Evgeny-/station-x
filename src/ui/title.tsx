import { useLayoutEffect, useRef, useState } from "preact/hooks";

const ctx = document.createElement("canvas").getContext("2d")!;
const FONT = (px: number) => `${px}px "League Gothic", "Oswald", Impact, sans-serif`;
const LEADING = 0.84;

/** "Memory Land (Reverse Edit)" → ["Memory Land", "Reverse Edit"]. */
export function splitTitle(text: string): [string, string] {
  const m = text.match(/^(.+?)\s*[([]([^()[\]]+)[)\]]$/);
  return m ? [m[1], m[2]] : [text, ""];
}

function wrap(words: string[], px: number, maxW: number): string[] | null {
  ctx.font = FONT(px);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (!line || ctx.measureText(next).width <= maxW) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  lines.push(line);
  return lines.every((l) => ctx.measureText(l).width <= maxW) ? lines : null;
}

/**
 * The title is set as large as its box allows, broken only between words, at most three lines.
 * The box itself has a fixed size, so a long or short title never moves anything else.
 */
export function FittedTitle({ text, max }: { text: string; max: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ px: number; lines: string[] }>({ px: 0, lines: [] });

  useLayoutEffect(() => {
    const el = box.current!;
    const run = () => {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      if (!w || !h) return;
      const words = text.toUpperCase().split(/\s+/).filter(Boolean);
      let px = Math.min(max, h / LEADING);
      for (; px > 28; px -= 2) {
        const lines = wrap(words, px, w);
        if (lines && lines.length <= 3 && lines.length * px * LEADING <= h) {
          setFit({ px, lines });
          return;
        }
      }
      // Pathological titles: smallest size, let the box clip.
      setFit({ px, lines: wrap(words, px, w) ?? [text.toUpperCase()] });
    };
    run();
    document.fonts?.ready.then(run);
    const ro = new ResizeObserver(run);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, max]);

  return (
    <div class="title-box" ref={box}>
      <h1 class="title" style={{ fontSize: `${fit.px}px` }} aria-label={text}>
        {fit.lines.map((l, i) => (
          <span class="line redact" key={`${i}-${l}`} aria-hidden="true">
            {l}
          </span>
        ))}
      </h1>
    </div>
  );
}
