import { render } from "preact";
import { App } from "./app";
import { setupMediaSession } from "./media-session";
import "./styles.css";

setupMediaSession();
render(<App />, document.getElementById("app")!);
