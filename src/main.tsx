import { render } from "preact";
import { App } from "./app";
import { startCatalog } from "./catalog";
import { startFavicon } from "./favicon";
import { setupMediaSession } from "./media-session";
import { startRoute } from "./route";
import "./styles.css";

startCatalog();
startRoute();
setupMediaSession();
startFavicon();
render(<App />, document.getElementById("app")!);
