import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Kiosk mode — swallow native browser affordances the webview still exposes.
window.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("selectstart", (e) => e.preventDefault());
window.addEventListener("dragstart", (e) => e.preventDefault());
window.addEventListener(
    "keydown",
    (e) => {
        // Block zoom, find, print, reload, view-source, devtools shortcuts.
        if (
            (e.ctrlKey && ["+", "-", "=", "0", "f", "p", "r", "u"].includes(e.key)) ||
            e.key === "F3" ||
            e.key === "F5" ||
            e.key === "F7" ||
            e.key === "F12"
        ) {
            e.preventDefault();
        }
    },
    {capture: true},
);
// Block pinch/ctrl-wheel zoom.
window.addEventListener(
    "wheel",
    (e) => {
        if (e.ctrlKey) e.preventDefault();
    },
    {passive: false},
);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
        <App/>
    </React.StrictMode>,
);
