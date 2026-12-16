import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App.tsx";
import { onSignedOut } from "./signed-out.ts";

let reloading = false;
onSignedOut(() => {
  if (reloading) return;
  reloading = true;
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
