import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App.tsx";
import { onSignedOut } from "./signed-out.ts";
import { wordsHeld } from "./typed-words.ts";

let reloading = false;
onSignedOut((anew) => {
  // Typed words are in the memory of this page alone. Then the sign-in stands in its place, and they are there again after it.
  if (!anew || reloading || wordsHeld()) return;
  reloading = true;
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
