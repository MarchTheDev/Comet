import { createRoot } from "react-dom/client";
import { StrictMode } from "react";
import App from "./App";
import "./index.css";
import "./edgeless.css";
import "./panes.css";
import "./noteMedia.css";
import { startEnterGuard } from "./utils/enterGuard";
import { startTypingLog } from "./utils/typingLog";
import { startFullScreenKey } from "./utils/windowChrome";

startTypingLog();
startEnterGuard();
startFullScreenKey();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
