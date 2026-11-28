import { useLayoutEffect, useRef } from "preact/hooks";

/**
 * FLIP: when rows with a [data-key] change place because `trigger` changed (a liked station
 * rising to the top), they glide from where they were. Any other re-render (the catalogue
 * loading, listener counts) just records positions, so nothing slides around on its own.
 */
export function useFlip(container: { current: HTMLElement | null }, trigger: string) {
  const last = useRef(new Map<string, number>());
  const lastTrigger = useRef(trigger);

  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const animate =
      trigger !== lastTrigger.current && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    lastTrigger.current = trigger;
    const next = new Map<string, number>();
    for (const el of root.querySelectorAll<HTMLElement>("[data-key]")) {
      const key = el.dataset.key!;
      const top = el.offsetTop;
      next.set(key, top);
      const before = last.current.get(key);
      if (!animate || before === undefined || Math.abs(before - top) < 1) continue;
      el.animate([{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0)" }], {
        duration: 380,
        easing: "cubic-bezier(.2, .8, .2, 1)",
      });
    }
    last.current = next;
  });
}
