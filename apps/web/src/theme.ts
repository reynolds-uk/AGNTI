// Keep in step with public/theme.js.
export type ThemeChoice = "system" | "light" | "dark";

const SYSTEM = "(prefers-color-scheme: dark)";
/** The browser bar's colour is the canvas token for each theme (DS1 A2). */
const BAR = { light: "#FFFFFF", dark: "#121212" } as const;

function storedChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem("agnti.theme");
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
  } catch {
    return "system";
  }
}

export function readChoice(): ThemeChoice {
  const c = document.documentElement.getAttribute("data-theme-choice");
  if (c === "light" || c === "dark" || c === "system") return c;
  return storedChoice();
}

function asChoice(value: unknown): ThemeChoice {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

function paint(choice: ThemeChoice): void {
  const safe = asChoice(choice);
  const theme = safe === "system" ? (window.matchMedia(SYSTEM).matches ? "dark" : "light") : safe;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.setAttribute("data-theme-choice", safe);
  // Both of them: the browser reads the one for its own setting, which may not be the one that was chosen here.
  for (const bar of document.querySelectorAll('meta[name="theme-color"]')) bar.setAttribute("content", BAR[theme]);
}

export function applyChoice(choice: ThemeChoice): void {
  const safe = asChoice(choice);
  try { localStorage.setItem("agnti.theme", safe); } catch { /* no storage */ }
  paint(safe);
}

/** While the choice is System, follow the system's light or dark setting as it changes. Returns a stop function. */
export function followSystem(): () => void {
  const m = window.matchMedia(SYSTEM);
  const on = () => { if (readChoice() === "system") paint("system"); };
  m.addEventListener("change", on);
  return () => m.removeEventListener("change", on);
}
