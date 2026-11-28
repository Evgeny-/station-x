import { getAnalyser, status } from "./engine";

/** Number of log-spaced bands from 40 Hz to 12 kHz. */
export const BANDS = 64;
const F_LO = 40;
const F_HI = 12000;
// Band index boundaries for the summary levels (≈150 Hz and ≈2 kHz).
const LOW_END = 15;
const MID_END = 44;

const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * What the backdrop reacts to. Every band has its own automatic gain (a floor and a ceiling that
 * follow the music), so a quiet 64 kbps stream moves as much as a loud one.
 * Without an analyser (iOS, a stream that sends no CORS headers) it makes up a slow pulse,
 * so the page never looks dead while something plays.
 */
export class Features {
  /** Per band, 0..1, smoothed for display. Low frequencies first. */
  readonly spec = new Float32Array(BANDS);
  low = 0;
  mid = 0;
  high = 0;
  /** 1 on a detected beat, then decays. */
  kick = 0;

  private floor = new Float32Array(BANDS);
  private ceil = new Float32Array(BANDS).fill(0.1);
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private edges: Int32Array | null = null;
  private edgesKey = "";
  private bassAvg = 0;
  private bassDev = 0.02;
  private sinceBeat = 1;

  /** True once everything has decayed to rest (nothing left to animate). */
  get settled(): boolean {
    return this.kick < 0.005 && this.low + this.mid + this.high < 0.01;
  }

  update(dt: number, now: number): void {
    const st = status.value;
    const a = st === "playing" ? getAnalyser() : null;
    if (a) this.measure(a, dt);
    else if (st === "playing" || st === "connecting") this.pretend(dt, now, st === "connecting" ? 0.35 : 1);
    else this.rest(dt);
    this.low = avg(this.spec, 0, LOW_END);
    this.mid = avg(this.spec, LOW_END, MID_END);
    this.high = avg(this.spec, MID_END, BANDS);
    this.kick *= Math.exp(-dt * 4.5);
  }

  private measure(a: AnalyserNode, dt: number) {
    if (!this.bins || this.bins.length !== a.frequencyBinCount) this.bins = new Uint8Array(a.frequencyBinCount);
    a.getByteFrequencyData(this.bins);
    const key = `${a.context.sampleRate}/${a.fftSize}`;
    if (key !== this.edgesKey) {
      const hz = a.context.sampleRate / a.fftSize;
      this.edges = new Int32Array(BANDS + 1);
      for (let i = 0; i <= BANDS; i++) {
        const f = F_LO * Math.pow(F_HI / F_LO, i / BANDS);
        this.edges[i] = Math.min(this.bins.length - 1, Math.max(1, Math.round(f / hz)));
      }
      this.edgesKey = key;
    }
    const e = this.edges!;
    let bass = 0;
    for (let i = 0; i < BANDS; i++) {
      const from = e[i];
      const to = Math.max(from, e[i + 1] - 1);
      let sum = 0;
      for (let b = from; b <= to; b++) sum += this.bins[b];
      const raw = sum / ((to - from + 1) * 255);
      if (i < LOW_END) bass += raw;
      // Floor: drops at once, creeps up. Ceiling: jumps at once, sinks slowly.
      const fl = this.floor[i];
      this.floor[i] = raw < fl ? fl + (raw - fl) * Math.min(1, dt * 10) : fl + (raw - fl) * dt * 0.35;
      const cl = this.ceil[i];
      this.ceil[i] = raw > cl ? raw : cl + (raw - cl) * dt * 0.3;
      const n = clamp((raw - this.floor[i]) / Math.max(0.06, this.ceil[i] - this.floor[i]));
      this.approach(i, n, dt);
    }
    // Beat: the bass jumps well above its recent average.
    bass /= LOW_END;
    const dev = bass - this.bassAvg;
    this.bassAvg += dev * Math.min(1, dt * 2.5);
    this.bassDev += (Math.abs(dev) - this.bassDev) * Math.min(1, dt * 1.5);
    this.sinceBeat += dt;
    if (dev > Math.max(0.02, this.bassDev * 1.8) && this.sinceBeat > 0.28) {
      this.kick = 1;
      this.sinceBeat = 0;
    }
  }

  /** A slow, plausible pulse for streams we cannot hear (about 104 bpm). */
  private pretend(dt: number, now: number, gain: number) {
    const t = now / 1000;
    for (let i = 0; i < BANDS; i++) {
      const x = i / BANDS;
      const n = 0.45 + 0.3 * Math.sin(t * 0.9 + x * 7) * Math.sin(t * 0.37 + x * 3 + 1) + 0.15 * Math.sin(t * 2.3 + x * 19);
      this.approach(i, clamp(n) * gain, dt);
    }
    this.sinceBeat += dt;
    if (this.sinceBeat > 60 / 104) {
      this.kick = 0.5 * gain;
      this.sinceBeat = 0;
    }
  }

  private rest(dt: number) {
    for (let i = 0; i < BANDS; i++) this.approach(i, 0, dt);
  }

  private approach(i: number, target: number, dt: number) {
    const v = this.spec[i];
    this.spec[i] = v + (target - v) * Math.min(1, dt * (target > v ? 16 : 5));
  }
}

function avg(a: Float32Array, from: number, to: number): number {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i];
  return s / (to - from);
}
