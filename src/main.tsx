import { render } from "preact";
import { App } from "./app";
import { startCatalog } from "./catalog";
import { setupMediaSession } from "./media-session";
import "./styles.css";

startCatalog();
setupMediaSession();
render(<App />, document.getElementById("app")!);
