import { effect } from "@preact/signals";
import { station } from "./engine";

/*
 * Every station has its own address, e.g. radio.evgeny.io/secret-agent. The address follows the
 * selected station, and opening one selects its station (sound still waits for a click, as browsers
 * require). It is replaced, not pushed, so Back leaves the radio instead of walking through stations.
 * The server must answer any path with index.html.
 */
export const slug = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** The station named by the address the page was opened with, or "". */
export const opened = location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();

export function startRoute() {
  effect(() => {
    const st = station.value;
    // No station yet: leave the address alone, it may still be waiting for its station.
    if (!st) return;
    const path = `/${slug(st.name)}`;
    if (location.pathname !== path) history.replaceState(null, "", path + location.search + location.hash);
  });
}
