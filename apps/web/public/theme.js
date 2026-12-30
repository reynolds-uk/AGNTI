// Runs before the first paint, so the page never flashes the wrong theme.
// A file, not inline, because the content security policy allows scripts from this origin only.
// Keep in step with src/theme.ts.
(function () {
  var choice = "system";
  try {
    var saved = localStorage.getItem("agnti.theme");
    if (saved === "light" || saved === "dark" || saved === "system") choice = saved;
  } catch (e) { /* no storage: follow the system */ }
  var dark = false;
  try { dark = window.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { /* light */ }
  var theme = choice === "system" ? (dark ? "dark" : "light") : choice;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.setAttribute("data-theme-choice", choice);
  var bars = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < bars.length; i += 1) bars[i].setAttribute("content", theme === "dark" ? "#121212" : "#FFFFFF");
})();
