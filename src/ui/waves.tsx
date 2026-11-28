import { useEffect, useRef } from "preact/hooks";
import { getAnalyser, status } from "../engine";

/*
 * Three interlacing sine waves after Maurice Binder's Charade titles (1963).
 * With the analyser available, each wave follows one band of the music:
 * ink = lows, vermilion = mids, paper = highs. Without it (iOS, a stream without CORS)
 * they breathe on their own. Paused: a flat line. Signal lost: broken dashes.
 */

const INK = "#1A1819";
const VERMILION = "#DD4224";
const PAPER = "#F6F6F3";

interface Wave {
  color: string;
  width: number;
  length: number; // px per period
  speed: number; // radians per second at rest
  band: [number, number]; // Hz
  max: number; // amplitude at full level, as a share of half the height
}

const WAVES: Wave[] = [
  { color: INK, width: 7, length: 300, speed: 0.9, band: [40, 220], max: 0.78 },
  { color: VERMILION, width: 5, length: 200, speed: 1.4, band: [250, 2000], max: 0.62 },
  { color: PAPER, width: 3, length: 400, speed: 0.6, band: [2200, 9000], max: 0.7 },
];

export function Waves() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext("2d")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let last = performance.now();
    const phase = [0, 1.7, 3.1];
    const level = [0, 0, 0];
    let bins: Uint8Array<ArrayBuffer> | null = null;

    const size = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const bandLevel = (a: AnalyserNode, [lo, hi]: [number, number]) => {
      const hz = a.context.sampleRate / a.fftSize;
      const from = Math.max(1, Math.floor(lo / hz));
      const to = Math.min(bins!.length - 1, Math.ceil(hi / hz));
      let sum = 0;
      for (let i = from; i <= to; i++) sum += bins![i];
      return sum / ((to - from + 1) * 255);
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = status.value;
      const a = getAnalyser();
      const flowing = st === "playing";
      const lost = st === "reconnecting" || st === "failed";

      // Target level per wave.
      const target = [0, 0, 0];
      if (flowing && a) {
        if (!bins || bins.length !== a.frequencyBinCount) bins = new Uint8Array(a.frequencyBinCount);
        a.getByteFrequencyData(bins);
        WAVES.forEach((w, i) => {
          // Lift quiet passages a little so the line never looks dead while music plays.
          target[i] = Math.min(1, Math.pow(bandLevel(a, w.band) * 1.6, 1.3) + 0.06);
        });
      } else if (flowing || st === "connecting") {
        const t = now / 1000;
        target[0] = 0.45 + 0.15 * Math.sin(t * 0.9);
        target[1] = 0.35 + 0.15 * Math.sin(t * 1.3 + 1);
        target[2] = 0.4 + 0.12 * Math.sin(t * 0.7 + 2);
        if (st === "connecting") target.forEach((_, i) => (target[i] *= 0.3));
      } else if (lost) {
        target.fill(0.5);
      }

      // Fast attack, slow release, like a VU needle.
      for (let i = 0; i < 3; i++) {
        const k = target[i] > level[i] ? 18 : 4;
        level[i] = reduced.matches ? target[i] : level[i] + (target[i] - level[i]) * Math.min(1, k * dt);
        phase[i] += WAVES[i].speed * dt * (lost ? 0 : 0.6 + level[i] * 1.6);
      }

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const mid = h / 2;
      g.clearRect(0, 0, w, h);
      g.setLineDash(lost ? [3, 19] : []);
      // Lost signal steps like a broken film loop instead of flowing.
      const jitter = lost ? Math.floor(now / 120) % 4 : 0;
      WAVES.forEach((wave, i) => {
        const amp = Math.max(0.5, level[i] * wave.max * (h / 2 - wave.width));
        g.beginPath();
        g.lineWidth = wave.width;
        g.strokeStyle = wave.color;
        for (let x = -4; x <= w + 4; x += 3) {
          const y = mid + amp * Math.sin((2 * Math.PI * x) / wave.length + phase[i] + jitter);
          if (x === -4) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      });

      const settled = !flowing && !lost && st !== "connecting" && level.every((l) => l < 0.01);
      if (!settled && !document.hidden && !reduced.matches) raf = requestAnimationFrame(frame);
      else raf = 0;
    };

    const kick = () => {
      if (!raf && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    size();
    const ro = new ResizeObserver(() => {
      size();
      kick();
      if (!raf) frame(performance.now());
    });
    ro.observe(canvas);
    const unsub = status.subscribe(() => kick());
    document.addEventListener("visibilitychange", kick);
    kick();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      unsub();
      document.removeEventListener("visibilitychange", kick);
    };
  }, []);

  return <canvas class="signal" ref={ref} aria-hidden="true" />;
}
