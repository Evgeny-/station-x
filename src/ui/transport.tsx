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

/** Seven paper strips of increasing length; also a keyboard slider and a wheel target. */
function Volume() {
  const level = muted.value ? 0 : Math.round(volume.value * STEPS);
  const set = (n: number) => setVolume(Math.max(0, Math.min(STEPS, n)) / STEPS);
  return (
    <div class="vol">
      <button class="label vol-label" onClick={() => setMuted(!muted.value)} aria-pressed={muted.value}>
        {muted.value ? "Muted" : "Volume"}
      </button>
      <div
        class="volume"
        role="slider"
        tabIndex={0}
        aria-label="Volume"
        aria-valuemin={0}
        aria-valuemax={STEPS}
        aria-valuenow={level}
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
          <button
            tabIndex={-1}
            class={i < level ? "on" : ""}
            style={{ width: `${16 + i * 6}px` }}
            aria-label={`Volume ${i + 1} of ${STEPS}`}
            onClick={() => set(level === i + 1 ? i : i + 1)}
          />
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
