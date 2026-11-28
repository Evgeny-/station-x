import {
  askNotifications,
  isOn,
  muted,
  retryIn,
  setMuted,
  setVolume,
  station,
  status,
  stream,
  toggle,
  volume,
} from "../engine";
import { streamLabel } from "../stations";
import { PlayShape } from "./icons";
import { QualityPicker, STATUS_LABEL } from "./now";

const STEPS = 7;

/**
 * Seven paper strips of increasing length. The whole box is one hit area: click or drag anywhere
 * (gaps included) and the height of the pointer sets the level; also arrow keys and the wheel.
 */
function Volume() {
  const level = muted.value ? 0 : Math.round(volume.value * STEPS);
  const set = (n: number) => setVolume(Math.max(0, Math.min(STEPS, n)) / STEPS);
  const fromPointer = (el: HTMLElement, y: number) => {
    const r = el.getBoundingClientRect();
    // Bottom edge = 0, each strip owns an equal slice above it.
    set(Math.ceil(((r.bottom - y) / r.height) * STEPS));
  };
  return (
    <div class="vol">
      <button class="label vol-label" onClick={() => setMuted(!muted.value)} aria-pressed={muted.value}>
        <span>{muted.value ? "Muted" : "Volume"}</span>
      </button>
      <div
        class="volume"
        role="slider"
        tabIndex={0}
        aria-label="Volume"
        aria-valuemin={0}
        aria-valuemax={STEPS}
        aria-valuenow={level}
        onPointerDown={(e) => {
          const el = e.currentTarget as HTMLElement;
          el.setPointerCapture(e.pointerId);
          fromPointer(el, e.clientY);
        }}
        onPointerMove={(e) => {
          const el = e.currentTarget as HTMLElement;
          if (el.hasPointerCapture(e.pointerId)) fromPointer(el, e.clientY);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowRight") set(level + 1);
          else if (e.key === "ArrowDown" || e.key === "ArrowLeft") set(level - 1);
          else return;
          e.preventDefault();
        }}
        onWheel={(e) => {
          e.preventDefault();
          set(level + (e.deltaY < 0 ? 1 : -1));
        }}
      >
        {Array.from({ length: STEPS }, (_, i) => (
          <span class={i < level ? "on" : ""} style={{ width: `${16 + i * 6}px` }} />
        ))}
      </div>
    </div>
  );
}

export function Transport() {
  const st = station.value;
  const s = status.value;
  const q = stream.value ? streamLabel(stream.value) : "";
  const detail =
    s === "reconnecting"
      ? retryIn.value > 0
        ? `Retrying in ${retryIn.value} s`
        : "Retrying…"
      : [STATUS_LABEL[s], q].filter(Boolean).join(" · ");
  return (
    <div class="transport">
      <button
        class="play"
        disabled={!st}
        aria-label={isOn.value ? "Pause" : "Play"}
        onClick={() => {
          askNotifications();
          toggle();
        }}
      >
        <PlayShape on={isOn.value} />
      </button>
      <div class="on-air">
        <strong>{st?.name ?? "Listening Post"}</strong>
        <span class="label">{st ? detail : "Pick a station"}</span>
      </div>
      <QualityPicker class="quality" />
      <Volume />
    </div>
  );
}
