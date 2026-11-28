import { effect } from "@preact/signals";
import { isOn, pause, station, toggle } from "./engine";
import { nowPlaying } from "./library";

/** Media keys, lock screen and Control Centre: title, artist, artwork, play/pause. */
export function setupMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => toggle());
  ms.setActionHandler("pause", () => pause());
  ms.setActionHandler("stop", () => pause());

  effect(() => {
    const st = station.value;
    const t = nowPlaying.value;
    if (!st) return;
    const art = t?.cover ?? st.image;
    ms.metadata = new MediaMetadata({
      title: t?.title || st.name,
      artist: t?.artist || st.network,
      album: st.name,
      artwork: art ? [{ src: art, sizes: "600x600" }] : [],
    });
  });

  effect(() => {
    ms.playbackState = isOn.value ? "playing" : station.value ? "paused" : "none";
  });

  effect(() => {
    const t = nowPlaying.value;
    const st = station.value;
    document.title = isOn.value && st ? `${t?.title ? `${t.title} · ` : ""}${st.name}` : "Listening Post";
  });
}
