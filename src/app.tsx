import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { muted, setMuted, toggle } from "./engine";
import { favTracks } from "./library";
import { Wordmark } from "./ui/icons";
import { HistoryPanel, SavedPanel, StationsPanel } from "./ui/lists";
import { Now } from "./ui/now";
import { Transport } from "./ui/transport";

type Tab = "stations" | "saved" | "history";
const tab = signal<Tab>("stations");

/** Space plays/pauses and M mutes, unless the user is typing or on a control that uses the key. */
function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable], button, a, [role=slider]")) return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      } else if (e.key === "m" || e.key === "M") {
        setMuted(!muted.value);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}

export function App() {
  useShortcuts();
  const tabs: [Tab, string, number?][] = [
    ["stations", "Stations"],
    ["saved", "Saved", favTracks.value.length],
    ["history", "History"],
  ];
  return (
    <div class="poster">
      <section class="block" aria-label="Now playing">
        <header class="masthead">
          <a class="wordmark" href="/" aria-label="Listening Post">
            <Wordmark />
            <span>Listening Post</span>
          </a>
          <nav class="tabs" role="tablist" aria-label="Sections">
            {tabs.map(([id, label, n]) => (
              <button
                class="tab label"
                role="tab"
                aria-selected={tab.value === id}
                onClick={() => (tab.value = id)}
              >
                {label}
                {n ? <span class="n">{n}</span> : null}
              </button>
            ))}
          </nav>
        </header>
        <Now />
        <Transport />
      </section>
      <section class="paper" aria-label={tab.value}>
        {tab.value === "stations" && <StationsPanel />}
        {tab.value === "saved" && <SavedPanel />}
        {tab.value === "history" && <HistoryPanel />}
      </section>
    </div>
  );
}
