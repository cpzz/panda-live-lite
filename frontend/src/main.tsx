import "katex/dist/katex.min.css";
import React from "react";
import { createRoot } from "react-dom/client";
import { installBridge } from "./shared/bridge";
import { settingsStore } from "./services/settings-store";
import App from "./App";

// Install the window.panda bridge before any ported module touches it.
const bridge = installBridge();

const container = document.getElementById("root");
const root = createRoot(container!);

void settingsStore.load(bridge).then(() => {
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});