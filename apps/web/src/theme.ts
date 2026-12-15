// Keep in step with public/theme.js.
export type ThemeChoice = "system" | "light" | "dark";

export function readChoice(): ThemeChoice {
  const c = document.documentElement.getAttribute("data-theme-choice");
  return c === "light" || c === "dark" ? c : "system";
}

export function applyChoice(choice: ThemeChoice): void {
  try { localStorage.setItem("agnti.theme", choice); } catch { /* no storage */ }
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = choice === "system" ? (dark ? "dark" : "light") : choice;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.setAttribute("data-theme-choice", choice);
}
