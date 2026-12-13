import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(<App />);

// Dev server URLs are not production bundles and must not form an offline shell.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js", {updateViaCache: "none"})
    .catch(error => console.warn("The offline app shell is unavailable.", error));
}
