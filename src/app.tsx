import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { muted, setMuted, toggle } from "./engine";
import { favTracks } from "./library";
import { theme, type Theme } from "./themes";
import { Backdrop } from "./ui/backdrop";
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

/** The station's colours as CSS variables on the page, so the list and the body follow too;
 * the browser's own toolbar takes the block colour. */
function useTheme(t: Theme) {
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--t-bg", t.bg);
    root.setProperty("--t-ink", t.ink);
    root.setProperty("--t-paper", t.paper);
    root.setProperty("--t-hot", t.hot);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bg);
  }, [t]);
}

export function App() {
  useShortcuts();
  useTheme(theme.value);
  const tabs: [Tab, string, number?][] = [
    ["stations", "Stations"],
    ["saved", "Saved", favTracks.value.length],
    ["history", "History"],
  ];
  return (
    <div class="poster">
      <section class="block" aria-label="Now playing">
        <Backdrop />
        <header class="masthead">
          <nav class="tabs" role="tablist" aria-label="Sections">
            {tabs.map(([id, label, n]) => (
              <button
                class="tab"
                role="tab"
                aria-selected={tab.value === id}
                onClick={() => (tab.value = id)}
              >
                {label}
                {n ? <sup class="n label">{n}</sup> : null}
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
