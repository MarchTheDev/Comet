import { createRoot } from "react-dom/client";
import { StrictMode } from "react";
import App from "./App";
import "./index.css";
import { startEnterGuard } from "./utils/enterGuard";
import { startSmoothCaret } from "./utils/smoothCaret";
import { startTypingLog } from "./utils/typingLog";
import { startFullScreenKey } from "./utils/windowChrome";

startTypingLog();
startEnterGuard();
startFullScreenKey();
startSmoothCaret();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
