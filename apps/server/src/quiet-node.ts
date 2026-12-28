// Stops only Node's SQLite experimental warning from being printed by commands.
// Every other warning still prints as Node normally prints it.

function isSqliteExperimental(name: string, message: string): boolean {
  return name === "ExperimentalWarning" && message.startsWith("SQLite is an experimental feature");
}

function warningNames(warning: unknown, second: unknown): string[] {
  const names: string[] = [];
  if (warning instanceof Error && typeof warning.name === "string") names.push(warning.name);
  if (typeof second === "string") names.push(second);
  else if (second !== null && typeof second === "object") {
    const type = (second as { type?: unknown }).type;
    if (typeof type === "string") names.push(type);
  }
  if (names.length === 0 && typeof warning === "string") names.push("Warning");
  return names;
}

let installed = false;

/**
 * Stops exactly the "SQLite is an experimental feature" warning. Calling it
 * more than once, or on a Node version that does not print that warning, is safe.
 */
export function quietNode(): void {
  if (installed) return;
  installed = true;
  const emit = process.emitWarning;
  process.emitWarning = function (...args: unknown[]): void {
    const warning = args[0];
    const message = warning instanceof Error ? warning.message : typeof warning === "string" ? warning : "";
    const names = warningNames(warning, args[1]);
    if (names.some((name) => isSqliteExperimental(name, message))) return;
    Reflect.apply(emit, process, args);
  } as typeof process.emitWarning;
}

// Install on load so that a static import of node:sqlite later in the same
// command file cannot print the warning before the command calls quietNode().
quietNode();
