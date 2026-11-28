import { getAnalyser, status } from "./engine";

/** Number of log-spaced bands from 40 Hz to 12 kHz. */
export const BANDS = 64;
const F_LO = 40;
const F_HI = 12000;
// Band index boundaries for the summary levels (≈150 Hz and ≈2 kHz).
const LOW_END = 15;
const MID_END = 44;

const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

// Beat clock: onsets are collected into an envelope, its autocorrelation gives the tempo and a comb
// over the last few bars gives the phase. Beats then fire on that grid, not on every loud bass note.
/** Onset envelope resolution, seconds. */
const BIN = 0.02;
/** 6.4 s of onsets for each estimate. */
const HIST = 320;
/** Tempo range in bins: 0.30 s (200 bpm) to 1.04 s (58 bpm). */
const MIN_LAG = 15;
const MAX_LAG = 52;
/** How far the best period must stand above the average one to count as a steady beat. */
const STEADY = 1.3;
/** Fire this early: the FFT window and the shapes' rise both lag the sound a little. */
const LEAD = 0.04;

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
  /** Counts detected beats, so a consumer can tell a new one arrived. */
  beats = 0;

  private floor = new Float32Array(BANDS);
  private ceil = new Float32Array(BANDS).fill(0.1);
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private edges: Int32Array | null = null;
  private edgesKey = "";
  private prev = new Float32Array(MID_END);
  private fluxAvg = 0.01;
  private sinceBeat = 1;
  private env = new Float32Array(HIST);
  private head = 0;
  private binLeft = BIN;
  private clock = 0;
  private sinceEstimate = 0;
  private nextBeat = 0;
  /** A different tempo (in bins) that won the latest estimates, and how many in a row. */
  private candidate = 0;
  private wins = 0;
  private lastFire = -1;
  /** Estimates in a row without a steady beat; the clock stops after three (1.5 s). */
  private weak = 0;
  /** Seconds per beat while the music has a steady beat, else 0 (beats then follow bass onsets). */
  period = 0;
  /** How clearly the tempo stands out (best period against the average one). */
  steadiness = 0;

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
    let flux = 0;
    let onset = 0;
    for (let i = 0; i < BANDS; i++) {
      const from = e[i];
      const to = Math.max(from, e[i + 1] - 1);
      let sum = 0;
      for (let b = from; b <= to; b++) sum += this.bins[b];
      const raw = sum / ((to - from + 1) * 255);
      if (i < MID_END) {
        const rise = Math.max(0, raw - this.prev[i]);
        this.prev[i] = raw;
        if (i < LOW_END) flux += rise;
        onset += i < LOW_END ? rise : 0.6 * rise;
      }
      // Floor: drops at once, creeps up. Ceiling: jumps at once, sinks slowly.
      const fl = this.floor[i];
      this.floor[i] = raw < fl ? fl + (raw - fl) * Math.min(1, dt * 10) : fl + (raw - fl) * dt * 0.35;
      const cl = this.ceil[i];
      this.ceil[i] = raw > cl ? raw : cl + (raw - cl) * dt * 0.3;
      const n = clamp((raw - this.floor[i]) / Math.max(0.06, this.ceil[i] - this.floor[i]));
      this.approach(i, n, dt);
    }
    // Onsets (how much the bass and mids rose since the last frame) feed the beat clock.
    this.clock += dt;
    this.env[this.head] += onset;
    this.binLeft -= dt;
    while (this.binLeft <= 0) {
      this.binLeft += BIN;
      this.head = (this.head + 1) % HIST;
      this.env[this.head] = 0;
    }
    this.sinceEstimate += dt;
    if (this.sinceEstimate >= 0.5) {
      this.sinceEstimate = 0;
      this.estimate();
    }
    this.sinceBeat += dt;
    flux /= LOW_END;
    if (this.period > 0) {
      if (this.clock >= this.nextBeat - LEAD) {
        this.fire();
        this.nextBeat += this.period;
        if (this.nextBeat < this.clock) this.nextBeat = this.clock + this.period;
      }
    } else if (flux > this.fluxAvg * 2.2 + 0.006 && this.sinceBeat > 0.4) {
      // No steady beat: only strong accents count (bass flux well above its running average), at
      // most about twice a second, so loose music does not twitch at random.
      this.fire();
    }
    this.fluxAvg += (flux - this.fluxAvg) * Math.min(1, dt * 1.2);
  }

  private fire() {
    this.lastFire = this.clock;
    this.kick = 1;
    this.beats++;
    this.sinceBeat = 0;
  }

  /**
   * Tempo by autocorrelation of the onset envelope, phase by a comb over it. A running tempo is sticky:
   * a different one takes over only after it has clearly won three estimates in a row (1.5 s), and
   * corrections to phase and period are small, so beats stay evenly spaced.
   */
  private estimate() {
    const n = HIST;
    const x = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      x[i] = this.env[(this.head + 1 + i) % n]; // oldest first; x[n - 1] is the bin filling now
      mean += x[i];
    }
    mean /= n;
    for (let i = 0; i < n; i++) x[i] = Math.max(0, x[i] - mean);
    const r = new Float32Array(MAX_LAG + 2);
    let avg = 0;
    for (let lag = MIN_LAG - 1; lag <= MAX_LAG + 1; lag++) {
      let sum = 0;
      for (let i = lag; i < n; i++) sum += x[i] * x[i - lag];
      r[lag] = sum / (n - lag);
      if (lag >= MIN_LAG && lag <= MAX_LAG) avg += r[lag];
    }
    avg /= MAX_LAG - MIN_LAG + 1;
    // a gentle preference for 80 to 160 bpm, so a half or double tempo rarely wins
    const prior = (lag: number) => Math.exp(-0.5 * (Math.log2((lag * BIN) / 0.5) / 0.9) ** 2);
    const at = (lag: number) => {
      if (lag < MIN_LAG || lag > MAX_LAG) return 0;
      const i = Math.floor(lag);
      return r[i] + (r[i + 1] - r[i]) * (lag - i);
    };
    // the peak near a lag, refined between bins
    const peak = (around: number) => {
      let li = Math.max(MIN_LAG, Math.min(MAX_LAG, Math.round(around)));
      for (let d = -2; d <= 2; d++) {
        const j = Math.round(around) + d;
        if (j >= MIN_LAG && j <= MAX_LAG && r[j] > r[li]) li = j;
      }
      const a = r[li - 1];
      const b = r[li];
      const c = r[li + 1];
      const den = a - 2 * b + c;
      return li + (den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0);
    };
    // when the last beat fell, for beats `lag` bins apart: the offset that best lines up the onsets
    const lastBeatFor = (lag: number) => {
      let bestPh = 0;
      let bestScore = -1;
      for (let ph = 0; ph < Math.ceil(lag); ph++) {
        let score = 0;
        let w = 1;
        for (let k = 0; ; k++) {
          const i = Math.round(n - 1 - ph - k * lag);
          if (i < 1) break;
          score += w * (x[i] + 0.5 * (x[i - 1] + (i + 1 < n ? x[i + 1] : 0)));
          w *= 0.85;
        }
        if (score > bestScore) {
          bestScore = score;
          bestPh = ph;
        }
      }
      return this.clock - (bestPh * BIN + (BIN - this.binLeft));
    };

    let bestLag = 0;
    let best = 0;
    for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
      if (r[lag] * prior(lag) > best) {
        best = r[lag] * prior(lag);
        bestLag = lag;
      }
    }
    this.steadiness = avg > 0 ? r[bestLag] / avg : 0;
    if (!bestLag || this.steadiness < STEADY) {
      if (++this.weak >= 3) {
        this.period = 0;
        this.candidate = 0;
      }
      return;
    }
    this.weak = 0;

    if (this.period > 0) {
      const run = this.period / BIN;
      const keep = Math.max(at(run) * prior(run), at(run * 2) * prior(run * 2), at(run / 2) * prior(run / 2));
      if (best > 1.3 * keep && Math.abs(bestLag - run) > 1.5) {
        // something else is winning: it must win three times in a row
        if (this.candidate && Math.abs(this.candidate - bestLag) <= 1.5) {
          if (++this.wins >= 3) this.start(peak(bestLag) * BIN, lastBeatFor(peak(bestLag)));
        } else {
          this.candidate = bestLag;
          this.wins = 1;
        }
        return;
      }
      this.candidate = 0;
      // the running beat holds: nudge its period and phase towards what the onsets say
      const lag = peak(run);
      if (Math.abs(lag - run) <= 1.5) this.period += 0.15 * (lag * BIN - this.period);
      let err = lastBeatFor(this.period / BIN) - this.nextBeat;
      err -= Math.round(err / this.period) * this.period;
      this.nextBeat += Math.max(-0.06, Math.min(0.06, (0.2 * err) / this.period)) * this.period;
      return;
    }
    // not running yet: start once two estimates in a row agree
    if (this.candidate && Math.abs(this.candidate - bestLag) <= 1.5) {
      const lag = peak(bestLag);
      this.start(lag * BIN, lastBeatFor(lag));
    } else {
      this.candidate = bestLag;
      this.wins = 1;
    }
  }

  private start(period: number, lastBeat: number) {
    this.candidate = 0;
    this.period = period;
    this.nextBeat = lastBeat + period;
    // never fire within half a beat of the last one
    while (this.nextBeat < this.clock || this.nextBeat - this.lastFire < 0.5 * period) this.nextBeat += period;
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
      this.beats++;
      this.sinceBeat = 0;
    }
  }

  private rest(dt: number) {
    this.period = 0;
    this.candidate = 0;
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
