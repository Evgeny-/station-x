import type { Station } from "../stations";

export function Star({ filled = false }: { filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.5l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17.4l-6.1 3.5 1.5-6.8-5.2-4.6 6.9-.7z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        stroke-width="2"
      />
    </svg>
  );
}

/** The North by Northwest arrow: out-links and the play hint on hover. */
export function Arrow() {
  return (
    <svg class="arrow" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 13L12 4M5 3.5h7.5V11" fill="none" stroke="currentColor" stroke-width="2.2" />
    </svg>
  );
}

/** Three waves cut out of one black sheet. */
export function Wordmark() {
  return (
    <svg class="wordmark-mark" viewBox="0 0 38 30" aria-hidden="true">
      <path
        fill-rule="evenodd"
        d="M0 0H38V30H0Z M4 9c3.5-4 6.5-4 10 0s6.5 4 10 0 6.5-4 10 0v3c-3.5-4-6.5-4-10 0s-6.5 4-10 0-6.5-4-10 0Z M4 19c3.5-4 6.5-4 10 0s6.5 4 10 0 6.5-4 10 0v2.5c-3.5-4-6.5-4-10 0s-6.5 4-10 0-6.5-4-10 0Z"
      />
    </svg>
  );
}

/** Play/pause: a black rectangle with the glyph cut out of it. */
export function PlayShape({ on }: { on: boolean }) {
  const glyph = on ? "M30 17H38V45H30Z M46 17H54V45H46Z" : "M34 17L58 31L34 45Z";
  return (
    <svg viewBox="0 0 84 62" aria-hidden="true">
      <path fill-rule="evenodd" d={`M0 0H84V62H0Z ${glyph}`} />
    </svg>
  );
}

/** Station artwork, or a cut-paper mark for stations that publish none. Fixed box, no reflow. */
export function StationArt({ st, class: cls = "" }: { st: Station; class?: string }) {
  if (st.image) return <img class={`thumb ${cls}`} src={st.image} alt="" loading="lazy" decoding="async" />;
  const m = st.mark ?? { text: st.name.slice(0, 2), shape: "circle" as const };
  return (
    <span class={`thumb mark m-${m.shape} ${cls}`} aria-hidden="true">
      <i />
      <b>{m.text}</b>
    </span>
  );
}
